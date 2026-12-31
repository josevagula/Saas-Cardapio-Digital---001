// Orders that landed in the database while this panel wasn't listening
// (tarefa 010). The realtime channel only announces what happens while it is
// connected: an order placed during an internet drop used to stay invisible
// until a reload. Kept free of './supabase' for scripts/test-queda.ts.
import type { Order } from '../types';
import { retryUntilSuccess } from './retry';

const HOUR = 60 * 60 * 1000;

// How far before the last successful check to look. created_at is the clock of
// the customer's phone, so a small margin would miss orders from a phone with
// the wrong time zone. Only ids are read, so two days cost a few KB.
export const LOOKBACK_MS = 48 * HOUR;

// An order found late prints by itself only within this age. Two hours is
// beyond any normal delivery: after that the customer has already called or
// given up, and a stack of last night's tickets would send the kitchen
// cooking. It still shows up on screen, where it can be printed by hand.
export const AUTO_PRINT_MAX_AGE_MS = 2 * HOUR;

export function shouldPrintLate(order: Pick<Order, 'status' | 'createdAt'>, now: number): boolean {
  if (order.status !== 'received' && order.status !== 'preparing') return false;
  // An unreadable date counts as recent: better a spare ticket than a lost order.
  return !(now - Date.parse(order.createdAt) > AUTO_PRINT_MAX_AGE_MS);
}

// Above this many orders at once nothing prints by itself: the owner is told
// how many there are and prints the ones that still matter.
export const AUTO_PRINT_MAX_BATCH = 20;

const BATCH_SIZE = 20;

// The id is chosen by the customer's browser. Anything else (quotes, commas,
// thousands of letters) breaks the list of ids sent in the URL and would hide
// the good orders next to it, so those are only ever read one by one.
const SAFE_ID = /^[A-Za-z0-9_-]{1,64}$/;

// An order that fails this many times while the server answers everything else
// is left out, so it can't hold the others or be asked for forever.
export const MAX_ORDER_ATTEMPTS = 3;

export interface OrderCatchupStatus {
  // The last attempt failed and another one is on the way.
  retrying: boolean;
  // Orders that exist but couldn't be read: the screen must not look complete.
  unread: number;
}

export interface OrderCatchupDeps {
  // The account's data is loaded on screen and is still this account's.
  isReady: () => boolean;
  // Loaded, added or deleted here in this session: never added again.
  isKnown: (id: string) => boolean;
  fetchIdsSince: (since: string) => Promise<string[]>;
  fetchByIds: (ids: string[]) => Promise<Order[]>;
  fetchOne: (id: string) => Promise<Order | null>;
  add: (order: Order) => void;
  print: (order: Order) => void;
  // An order that would have printed if it hadn't come with so many others.
  onHeld: (order: Order) => void;
  onStatus: (status: OrderCatchupStatus) => void;
  now?: () => number;
}

export function createOrderCatchup(deps: OrderCatchupDeps) {
  const now = deps.now ?? Date.now;
  // Announced live and not handled yet; these print whatever their date says.
  const live = new Set<string>();
  // Came with too many others: stay unprinted even if read in a later attempt.
  const held = new Set<string>();
  const failures = new Map<string, number>();
  let since = now();
  let lastCheck = 0;
  let stopped = false;
  let run = 0;
  let cancelRetry = () => {};
  const active = () => !stopped && deps.isReady();

  // Safe to call twice for the same order.
  const receive = (order: Order) => {
    const isNew = !deps.isKnown(order.id);
    const announced = live.delete(order.id);
    failures.delete(order.id);
    if (isNew) deps.add(order);
    if (!announced && !(isNew && shouldPrintLate(order, now()))) return;
    if (held.has(order.id)) deps.onHeld(order);
    else deps.print(order);
  };

  // The newest check replaces the one still running or waiting to retry, so
  // the internet coming back never waits for an old backoff.
  const check = () => {
    if (!active()) return;
    cancelRetry();
    const mine = ++run;
    const current = () => active() && mine === run;

    // One order at a time. A failure counts against the order only if the
    // server answers right after it; otherwise it is the connection, and the
    // whole check is retried for as long as it takes.
    const readOne = async (id: string) => {
      let order: Order | null;
      try {
        order = await deps.fetchOne(id);
      } catch {
        if (!current()) return;
        await deps.fetchIdsSince(new Date(now()).toISOString());
        failures.set(id, (failures.get(id) ?? 0) + 1);
        return;
      }
      if (!active()) return;
      if (order) receive(order);
      else { live.delete(id); failures.delete(id); } // deleted meanwhile
    };

    const attempt = async () => {
      const startedAt = now();
      const ids = await deps.fetchIdsSince(new Date(since - LOOKBACK_MS).toISOString());
      if (!current()) return;
      const wanted = [...new Set([...ids.filter(id => !deps.isKnown(id)), ...live])];
      [...failures.keys()].forEach(id => { if (!wanted.includes(id)) failures.delete(id); });
      // Orders already known to be unreadable don't count, or a pile of them
      // would stop the good ones from printing in every later check.
      const fresh = wanted.filter(id => !failures.has(id));
      if (fresh.length > AUTO_PRINT_MAX_BATCH) fresh.forEach(id => held.add(id));

      const inBatch = fresh.filter(id => SAFE_ID.test(id));
      const batched = new Set(inBatch);
      for (let i = 0; i < inBatch.length; i += BATCH_SIZE) {
        const batch = inBatch.slice(i, i + BATCH_SIZE);
        const found = await deps.fetchByIds(batch).catch((): Order[] => []);
        const orders = new Map(found.map((o): [string, Order] => [o.id, o]));
        if (!active()) return;
        batch.forEach(id => { const order = orders.get(id); if (order) receive(order); });
        for (const id of batch) {
          if (!current()) return;
          if (!orders.has(id)) await readOne(id);
        }
      }
      for (const id of wanted) {
        if (!current()) return;
        if (!batched.has(id)) await readOne(id);
      }
      if (!current()) return;

      const failed = wanted.filter(id => failures.has(id));
      if (failed.some(id => failures.get(id)! < MAX_ORDER_ATTEMPTS)) throw new Error(`${failed.length} pedido(s) não puderam ser lidos.`);
      since = startedAt;
      lastCheck = startedAt;
      deps.onStatus({ retrying: false, unread: failed.length });
    };

    cancelRetry = retryUntilSuccess(async () => {
      if (!current()) return;
      try {
        await attempt();
      } catch (err) {
        if (!current()) return;
        const unread = [...failures.values()].filter(n => n >= MAX_ORDER_ATTEMPTS).length;
        deps.onStatus({ retrying: true, unread });
        throw err;
      }
    }, { isSave: false });
  };

  return {
    check,
    checkIfOlderThan: (ms: number) => { if (now() - lastCheck >= ms) check(); },
    // A live announcement. While the account is still loading it only waits:
    // the check made when the load ends picks it up.
    arrived: (id: string) => {
      live.add(id);
      if (!active()) return;
      deps.fetchOne(id).then(order => {
        if (!active()) return;
        if (order) receive(order); else live.delete(id);
      }).catch(check);
    },
    stop: () => { stopped = true; cancelRetry(); }
  };
}

// Puts the number on an order without touching anything else, so a status the
// owner has just changed, or is still saving, is never replaced by an older
// copy from the database. `saved` is the copy last confirmed in the database;
// `numbered` replaces it when it is the one on screen, so nothing is re-sent.
export function withOrderNumber(orders: Order[], id: string, orderNumber: number, saved?: Order, numbered?: Order): Order[] {
  return orders.map(o => {
    if (o.id !== id || o.orderNumber != null) return o;
    return saved && numbered && o === saved ? numbered : { ...o, orderNumber };
  });
}
