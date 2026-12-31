// Decides when the signed-in account's local state may be saved to Supabase
// (tarefa 008). Kept free of './supabase' so scripts/test-promessas.ts can
// exercise it under plain `npx tsx`.
//
// - openFor: the account whose real data is loaded in local state (null = no
//   account, anonymous browsing). undefined = closed: nobody may save.
// - epoch: bumped every time the gate closes. A load remembers the epoch it
//   started with, so one that finishes after the gate closed again (another
//   account, or the Demonstração was opened meanwhile) is thrown away instead
//   of reopening the gate over the wrong data.
//
// Lives in a ref and is mutated synchronously: the save effects must see it
// closed in the very commit where the data on screen changes.
export interface AccountGate {
  openFor: string | null | undefined;
  epoch: number;
}

export function createAccountGate(): AccountGate {
  return { openFor: undefined, epoch: 0 };
}

// Returns the epoch a load starting now must present to reopen the gate.
export function closeGate(gate: AccountGate): number {
  gate.openFor = undefined;
  gate.epoch += 1;
  return gate.epoch;
}

export function isCurrentLoad(gate: AccountGate, epoch: number): boolean {
  return gate.epoch === epoch;
}

export function openGate(gate: AccountGate, ownerId: string | null, epoch: number): boolean {
  if (!isCurrentLoad(gate, epoch)) return false;
  gate.openFor = ownerId;
  return true;
}
