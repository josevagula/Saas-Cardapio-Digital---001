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

export interface OrderCatchupDeps {
  // The account's data is loaded on screen and is still this account's.
  isReady: () => boolean;
  // Loaded, added or deleted here in this session: never added again.
  isKnown: (id: string) => boolean;
  fetchIdsSince: (since: string) => Promise<string[]>;
  fetchByIds: (ids: string[]) => Promise<Order[]>;
  add: (order: Order) => void;
  print: (order: Order) => void;
  now?: () => number;
}

export function createOrderCatchup(deps: OrderCatchupDeps) {
  const now = deps.now ?? Date.now;
  // Announced live and not handled yet; these print whatever their date says.
  const live = new Set<string>();
  let since = now();
  let lastCheck = 0;
  let stopped = false;
  let run = 0;
  let cancelRetry = () => {};
  const active = () => !stopped && deps.isReady();

  const receive = (orders: Order[]) => {
    orders.forEach(order => {
      const isNew = !deps.isKnown(order.id);
      const announced = live.delete(order.id);
      if (isNew) deps.add(order);
      if (announced || (isNew && shouldPrintLate(order, now()))) deps.print(order);
    });
  };

  // The newest check replaces the one still running or waiting to retry, so
  // the internet coming back never waits for an old backoff.
  const check = () => {
    if (!active()) return;
    cancelRetry();
    const mine = ++run;
    const current = () => active() && mine === run;
    cancelRetry = retryUntilSuccess(async () => {
      if (!current()) return;
      const startedAt = now();
      const ids = await deps.fetchIdsSince(new Date(since - LOOKBACK_MS).toISOString());
      if (!current()) return;
      const wanted = [...new Set([...ids.filter(id => !deps.isKnown(id)), ...live])];
      const orders = wanted.length > 0 ? await deps.fetchByIds(wanted) : [];
      if (!current()) return;
      const position = new Map(wanted.map((id, i) => [id, i]));
      receive([...orders].sort((a, b) => position.get(a.id)! - position.get(b.id)!));
      wanted.forEach(id => live.delete(id));
      since = startedAt;
      lastCheck = startedAt;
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
      deps.fetchByIds([id]).then(orders => { if (active()) receive(orders); }).catch(check);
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
