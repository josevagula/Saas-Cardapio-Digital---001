// Every version so far kept a copy of the restaurant's data (customers with
// phone and address, orders, catalog...) in this browser under `sushi_*`, even
// after leaving the account (tarefa 009, LGPD). Nothing reads those copies any
// more: the account's data lives in Supabase and in memory only.
//
// Only `sushi_*` is account data. Kept on purpose: the login (sb-*), pending
// Termos acceptance, cookie consent, printer pairing, tutorial progress and
// other `zushy_*`/`zushy-*` preferences of this device.
export function clearAccountStorage() {
  try {
    const keys = Array.from({ length: localStorage.length }, (_, i) => localStorage.key(i));
    keys.forEach(key => { if (key?.startsWith('sushi_')) localStorage.removeItem(key); });
  } catch {
    /* storage blocked: nothing was ever written there either */
  }
}
