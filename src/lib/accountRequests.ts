// While someone is signed in, nothing may be read from or written to the
// database without that account's login (tarefa 009). Kept free of './supabase' for the tests.
//
// supabase-js falls back to the public key whenever it can't get a session
// token, e.g. the token expired and the internet is too unstable to renew it.
// Row-level security then answers a DELETE/PATCH with "ok, 0 rows": the panel
// showed "Tudo salvo" and the change was lost. A read comes back empty the same
// way. Failing the request instead keeps it retrying until the login is renewed.
let accountExpected = false;

export function setAccountExpected(expected: boolean) {
  accountExpected = expected;
}

export function guardAccountRequests(publicKey: string, send: typeof fetch): typeof fetch {
  return async (input, init) => {
    if (accountExpected) {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      if (url.includes('/rest/v1/')
        && new Headers(init?.headers).get('Authorization') === `Bearer ${publicKey}`) {
        throw new Error('Login ainda não renovado; tentando de novo.');
      }
    }
    return send(input, init);
  };
}
