import { createClient, SupabaseClient } from '@supabase/supabase-js';
import { guardAccountRequests } from './accountRequests';

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;

export const isSupabaseConfigured = Boolean(supabaseUrl && supabaseAnonKey);

if (!isSupabaseConfigured) {
  console.warn(
    'Supabase não configurado: defina VITE_SUPABASE_URL e VITE_SUPABASE_ANON_KEY no seu .env (veja .env.example). Login e cadastro não vão funcionar até isso ser feito.'
  );
}

// Falls back to a syntactically valid placeholder so the app doesn't crash at
// import time when the env vars aren't set yet — real calls will just fail
// with a clear network/auth error that the login/signup forms already handle.
const publicKey = supabaseAnonKey || 'placeholder-anon-key';
export const supabase: SupabaseClient = createClient(
  supabaseUrl || 'https://placeholder.supabase.co',
  publicKey,
  { global: { fetch: guardAccountRequests(publicKey, (input, init) => fetch(input, init)) } }
);

// Signs out this browser only (tarefa 009): the owner leaving on the phone must
// not drop the counter's computer. The saved session is erased before calling
// the library, which then has nothing to renew over the network: leaving is
// instant even offline (it used to hang ~25s and keep the session alive), and
// the other tabs of this browser are still told.
export async function signOutThisDevice(accessToken: string | undefined) {
  // Set by supabase-js itself (sb-<project>-auth-token), not public in its types.
  const { storageKey } = supabase.auth as unknown as { storageKey: string };
  try {
    localStorage.removeItem(storageKey);
  } catch {
    /* no storage: the library keeps the session in memory and clears it below */
  }
  await supabase.auth.signOut({ scope: 'local' });
  // Best effort: also ends this one session on the server.
  if (accessToken) void supabase.auth.admin.signOut(accessToken, 'local').catch(() => {});
}
