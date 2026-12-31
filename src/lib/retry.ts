import { useSyncExternalStore } from 'react';

// Tracks how many retryUntilSuccess() calls below are currently unresolved,
// across every sync-to-Supabase effect in the app. A save that's still
// mid-retry when the tab closes (or the connection drops) never reaches
// Supabase — no delete ever happens, the change just silently never existed
// server-side. This lets the UI show a "saving" indicator and warn before an
// unload that would abandon one of those pending writes.
let pendingCount = 0;
const listeners = new Set<() => void>();

function setPending(count: number) {
  pendingCount = count;
  listeners.forEach(l => l());
}

export function getSyncPendingCount() {
  return pendingCount;
}

function subscribeSyncPending(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useSyncPending() {
  return useSyncExternalStore(subscribeSyncPending, () => getSyncPendingCount() > 0);
}

// Resolves true as soon as nothing is waiting to be saved, or false when
// `timeoutMs` runs out first.
export function waitForPendingSaves(timeoutMs: number): Promise<boolean> {
  if (pendingCount === 0) return Promise.resolve(true);
  return new Promise(resolve => {
    const finish = (ok: boolean) => {
      clearTimeout(timer);
      listeners.delete(check);
      resolve(ok);
    };
    const check = () => { if (pendingCount === 0) finish(true); };
    const timer = setTimeout(() => finish(false), timeoutMs);
    listeners.add(check);
  });
}

// Retries an async operation with exponential backoff until it succeeds or is
// cancelled, instead of giving up silently after one failed attempt — a
// single failed save (or account data load) must never look to the user like
// their data just vanished.
// `isSave: false` is for loads: nothing of the user's would be lost by them.
export function retryUntilSuccess(fn: () => Promise<void>, { isSave = true }: { isSave?: boolean } = {}): () => void {
  let cancelled = false;
  // Guards against double-counting: markPending() runs on every attempt
  // (including retries), but a call to retryUntilSuccess() should only ever
  // occupy one slot in pendingCount until it finishes or is cancelled.
  let counted = false;

  const markPending = () => {
    if (isSave && !counted) {
      counted = true;
      activeSaves.add(cancel);
      setPending(pendingCount + 1);
    }
  };
  const markDone = () => {
    if (counted) {
      counted = false;
      activeSaves.delete(cancel);
      setPending(pendingCount - 1);
    }
  };

  const attempt = (n: number) => {
    markPending();
    fn().then(markDone).catch(err => {
      if (cancelled) {
        markDone();
        return;
      }
      console.error(`Attempt ${n + 1} failed, retrying:`, err);
      const delay = Math.min(2000 * 2 ** n, 30000);
      setTimeout(() => {
        if (!cancelled) attempt(n + 1);
        else markDone();
      }, delay);
    });
  };

  const cancel = () => {
    cancelled = true;
    markDone();
  };

  attempt(0);
  return cancel;
}

// Stops every save still being retried. For when the account they belong to is
// no longer signed in: they'd fail forever, or run later against data that was
// already reloaded (e.g. credit points of an order whose "entregue" was lost).
const activeSaves = new Set<() => void>();
export function abandonPendingSaves() {
  [...activeSaves].forEach(cancel => cancel());
}
