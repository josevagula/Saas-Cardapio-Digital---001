// True for exactly one of the tabs that ask for the same thing at the same
// time. localStorage alone can't tell: two tabs can both read "not printed
// yet" before either writes. The browser's lock is held a little longer than
// the write so the other tabs already see the mark when it is released.
type Locks = Pick<LockManager, 'request'>;
const browserLocks = (): Locks | undefined => (typeof navigator === 'undefined' ? undefined : navigator.locks);

export function claimOnce(
  name: string,
  isDone: () => boolean,
  markDone: () => void,
  locks: Locks | undefined = browserLocks(),
  holdMs = 3000
): Promise<boolean> {
  const claim = () => {
    if (isDone()) return false;
    markDone();
    return true;
  };
  if (!locks) return Promise.resolve(claim());
  return new Promise(resolve => {
    locks.request(name, { ifAvailable: true }, async lock => {
      const claimed = !!lock && claim();
      resolve(claimed);
      if (claimed) await new Promise(r => setTimeout(r, holdMs));
    }).catch(() => resolve(claim()));
  });
}
