// Pure helpers behind the categories/coupons/customers saves (tarefa 004).
// Deliberately free of any import of './supabase' so scripts/test-sync.ts can
// exercise them with a fake client under plain `npx tsx`.
//
// Why this exists: the old full-mirror save upserted the whole local list and then
// ran `delete ... where user_id = X and id not in (list)` — with an empty or
// partial local list (failed load, state not loaded yet, Supabase's 1000-row
// cap, another tab) that deleted real rows, and with an empty list it deleted
// every row of the account. Now a delete only ever happens for a key the
// owner explicitly removed on screen, always filtered by user_id + `in`.

export const DELETE_BATCH_SIZE = 100;
export const UPSERT_BATCH_SIZE = 200;
export const PAGE_SIZE = 1000;
export const MAX_PAGES = 200;

// Minimal shape of the Supabase client used here (the real one fits it).
export type SupabaseLike = { from: (table: string) => any };

// Per-table save state, kept in a ref in AppContext.
// - ownerId: the account this state belongs to. A save for any other userId
//   is skipped, so state left over from another account or from the
//   Demonstração can never be applied to the signed-in account.
// - synced: the exact objects last confirmed saved, by key.
// - pendingRemoved: keys the owner deleted on screen, not yet confirmed
//   deleted in Supabase.
// - order: key order of the last confirmed save (categories only care).
// - epoch: bumped on every reset, so a save that was in flight across a
//   reset doesn't write its result into the new state.
// - queue: saves of one table run one at a time, in order.
export interface SyncState<T> {
  ownerId: string | null;
  synced: Map<string, T>;
  pendingRemoved: Set<string>;
  order: string[];
  epoch: number;
  queue: Promise<void>;
}

export function createSyncState<T>(): SyncState<T> {
  return { ownerId: null, synced: new Map(), pendingRemoved: new Set(), order: [], epoch: 0, queue: Promise.resolve() };
}

// Clears everything and hands the state to `ownerId` (null = nobody: no save
// runs until a real account load sets it again), seeded with what was just
// loaded from Supabase for that account.
export function resetSyncState<T>(state: SyncState<T>, ownerId: string | null, loaded: T[], keyOf: (item: T) => string) {
  state.ownerId = ownerId;
  state.synced = new Map(loaded.map(item => [keyOf(item), item]));
  state.pendingRemoved = new Set();
  state.order = loaded.map(keyOf);
  state.epoch += 1;
}

export function diffForSync<T>(
  local: T[],
  synced: Map<string, T>,
  keyOf: (item: T) => string,
  pendingRemoved: Set<string>,
  options: { resendAllOnReorder?: boolean; lastOrder?: string[] } = {}
): { changed: T[]; removedKeys: string[]; localOrder: string[] } {
  const localOrder = local.map(keyOf);
  const localKeys = new Set(localOrder);
  // Never delete something that is on screen (e.g. a coupon recreated with
  // the same code after being deleted): it's upserted instead.
  const removedKeys = [...pendingRemoved].filter(k => !localKeys.has(k));
  let changed = local.filter(item => synced.get(keyOf(item)) !== item);
  // Category order isn't a column (display_order is reverted, see
  // workspaceRepo), but re-upserting every row in the new order is what the
  // old full upsert did on every save, so a reorder keeps that behaviour.
  if (options.resendAllOnReorder && options.lastOrder) {
    const sameOrder = localOrder.length === options.lastOrder.length && localOrder.every((k, i) => k === options.lastOrder![i]);
    if (!sameOrder) changed = local;
  }
  return { changed, removedKeys, localOrder };
}

export function chunk<T>(arr: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < arr.length; i += size) out.push(arr.slice(i, i + size));
  return out;
}

// postgrest-js wraps an `in` value in quotes only when it has , ( or ) and
// never escapes a quote, so a key with " or \ could turn one delete into
// several (or a 400 that jams the queue). Refuse it.
export function assertSafeKey(key: string) {
  if (typeof key !== 'string' || key.length === 0 || /["\\]/.test(key)) {
    throw new Error('Chave inválida para exclusão (vazia ou com aspas/barra invertida).');
  }
}

// Deletes only `removedKeys` (user_id + in, batches of 1..100; an empty list
// never touches the database), then upserts only `rows`. Error messages carry
// only error.message — never details/hint, which can hold a customer's phone.
export async function syncChangedRows(
  client: SupabaseLike,
  table: string,
  userId: string,
  rows: Record<string, unknown>[],
  onConflict: string,
  keyColumn: string,
  removedKeys: string[]
) {
  if (!userId) throw new Error(`Sem conta para salvar ${table}.`);
  removedKeys.forEach(assertSafeKey);
  for (const batch of chunk(removedKeys, DELETE_BATCH_SIZE)) {
    if (batch.length === 0) continue;
    const { error } = await client.from(table).delete().eq('user_id', userId).in(keyColumn, batch);
    if (error) throw new Error(`Failed to delete ${table} in Supabase: ${error.message}`);
  }
  for (const batch of chunk(rows, UPSERT_BATCH_SIZE)) {
    const { error } = await client.from(table).upsert(batch, { onConflict });
    if (error) throw new Error(`Failed to save ${table} to Supabase: ${error.message}`);
  }
}

// The customer's checkout already creates its row in `customers`, so a customer
// that is new on this screen usually exists in the database under another id.
// Sending the local id hit unique (user_id, phone) and the whole save, other
// customers' edits included, failed until a reload (tarefa 009).
//
// Before saving, each customer this session never saved is looked up by
// user_id + phone. A match is adopted: the row that already exists is updated
// and `onAdopt` puts its id on screen. Nothing is deleted or inserted twice; if
// the row appears between the lookup and the save, the retry finds it.
export interface CustomerIdentity { id: string; phone: string; name?: string; email?: string; address?: string }

export async function saveCustomersAdopting<T extends CustomerIdentity>(
  client: SupabaseLike,
  userId: string,
  changed: T[],
  isKnown: (item: T) => boolean,
  toRow: (item: T) => Record<string, unknown>,
  onAdopt: (localId: string, existing: CustomerIdentity) => void
) {
  if (!userId) throw new Error('Sem conta para salvar customers.');
  const toSave: T[] = [];
  const adopted: [string, CustomerIdentity][] = [];
  for (const item of changed) {
    if (isKnown(item)) { toSave.push(item); continue; }
    const { data, error } = await client.from('customers').select('id, phone, name, email, address')
      .eq('user_id', userId).eq('phone', item.phone).limit(1);
    if (error) throw new Error(`Failed to look up customers in Supabase: ${error.message}`);
    const existing = data?.[0] as CustomerIdentity | undefined;
    if (existing && existing.id !== item.id) {
      toSave.push(adoptCustomer(item, existing));
      adopted.push([item.id, existing]);
    } else {
      toSave.push(item);
    }
  }
  // A blank e-mail on screen only means this session never saw one: the customer
  // may have given it in an order since. Those rows go without the column (in
  // their own request, as one request has a single set of columns), so the
  // database keeps what it has; a new row is born with null.
  const rows = toSave.map(toRow);
  await syncChangedRows(client, 'customers', userId, rows.filter(r => r.email), 'id', 'id', []);
  await syncChangedRows(client, 'customers', userId, rows.filter(r => !r.email).map(({ email, ...rest }) => rest), 'id', 'id', []);
  adopted.forEach(([localId, existing]) => onAdopt(localId, existing));
}

// What the database already has wins: the local copy was filled from an order,
// and anyone can order with someone else's phone. Only blanks are completed.
// The owner's own edits aren't touched by this: a customer already loaded is
// saved as it is on screen, without going through the lookup.
export function adoptCustomer<T extends CustomerIdentity>(local: T, existing: CustomerIdentity): T {
  return {
    ...local,
    id: existing.id,
    name: existing.name || local.name,
    email: existing.email || local.email,
    address: existing.address || local.address || ''
  };
}

// One save of one table, meant to run inside state.queue. The diff is taken
// here, when the save actually runs. The state is updated only after every
// batch succeeded, only with the objects that were sent, and only if no reset
// happened meanwhile.
export async function runTableSync<T>(
  state: SyncState<T>,
  userId: string,
  local: T[],
  keyOf: (item: T) => string,
  save: (changed: T[], removedKeys: string[]) => Promise<void>,
  options: { resendAllOnReorder?: boolean } = {}
): Promise<void> {
  if (!userId || state.ownerId !== userId) return;
  const epoch = state.epoch;
  const { changed, removedKeys, localOrder } = diffForSync(local, state.synced, keyOf, state.pendingRemoved, {
    resendAllOnReorder: options.resendAllOnReorder,
    lastOrder: state.order
  });
  if (changed.length === 0 && removedKeys.length === 0) {
    state.order = localOrder;
    return;
  }
  await save(changed, removedKeys);
  if (state.epoch !== epoch || state.ownerId !== userId) return;
  changed.forEach(item => state.synced.set(keyOf(item), item));
  removedKeys.forEach(k => {
    state.synced.delete(k);
    state.pendingRemoved.delete(k);
  });
  state.order = localOrder;
}

// Queues runTableSync behind any earlier save of the same table.
export function enqueueTableSync<T>(
  state: SyncState<T>,
  userId: string,
  local: T[],
  keyOf: (item: T) => string,
  save: (changed: T[], removedKeys: string[]) => Promise<void>,
  options: { resendAllOnReorder?: boolean } = {}
): Promise<void> {
  const run = state.queue.then(() => runTableSync(state, userId, local, keyOf, save, options));
  state.queue = run.catch(() => {});
  return run;
}

// Reads every row past PostgREST's max_rows cap (1000 by default, maybe less
// on this project). Advances by what actually came back and stops only on an
// empty page — "fewer than pageSize" isn't trusted, since max_rows can be
// smaller than pageSize. Any page error, or hitting maxPages, throws: a
// partial list is never returned silently. Dedupes by id (a row inserted
// mid-read can shift the pages).
export async function fetchAllPages<R extends { id?: unknown }>(
  fetchPage: (from: number, to: number) => PromiseLike<{ data: R[] | null; error: { message: string } | null }>,
  pageSize = PAGE_SIZE,
  maxPages = MAX_PAGES
): Promise<R[]> {
  const all: R[] = [];
  let from = 0;
  for (let page = 0; ; page++) {
    if (page >= maxPages) {
      throw new Error(`Mais de ${maxPages} páginas; leitura interrompida para não carregar lista incompleta.`);
    }
    const { data, error } = await fetchPage(from, from + pageSize - 1);
    if (error) throw new Error(error.message);
    if (!data || data.length === 0) break;
    all.push(...data);
    from += data.length;
  }
  const seen = new Set<unknown>();
  return all.filter(r => {
    if (r.id === undefined || r.id === null) return true;
    if (seen.has(r.id)) return false;
    seen.add(r.id);
    return true;
  });
}
