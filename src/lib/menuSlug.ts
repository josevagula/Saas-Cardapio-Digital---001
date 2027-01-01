// The restaurant's public menu link (?menu=<slug>), kept free of './supabase'
// (the client comes as a parameter) so scripts/test-loja-nova.ts can exercise it.

// Applied on every keystroke, so it can't trim a hyphen still being typed.
export const cleanMenuSlugInput = (text: string) =>
  text.toLowerCase().trim().replace(/[^a-z0-9-_]/g, '-').replace(/-+/g, '-');

// What gets saved. '' = not a link (blank, or only hyphens).
export const normalizeMenuSlug = (text: string) =>
  cleanMenuSlugInput(text).replace(/^[-_]+|[-_]+$/g, '');

// "Sushi do Zé" -> "sushi-do-ze". Only a suggestion: the owner chooses.
export const suggestMenuSlug = (establishmentName: string) =>
  normalizeMenuSlug(normalizeMenuSlug(establishmentName.normalize('NFD').replace(/[\u0300-\u036f]/g, '')).slice(0, 40));

// Always the site's root: what the owner copies goes to customers.
export const publicMenuUrl = (slug: string) => `${window.location.origin}/?menu=${slug}`;

// - taken: another restaurant uses it; nothing was written.
// - failed: nothing changed. `current` is the link read back from the database,
//   when there was a write to check.
// - unconfirmed: the write got no answer and the link couldn't be read back, so
//   the database may hold either one.
export type MenuSlugResult =
  | { status: 'saved' | 'taken' | 'unconfirmed' }
  | { status: 'failed'; current?: string };

// Checked before saving because the migrations have no unique rule on
// menu_slug: two restaurants on one link would close the menu of BOTH (the
// public page expects a single row). If the database does have that rule, it
// answers 23505. This is the only code that writes the link (syncVisualConfig
// leaves it out), and it writes nothing else on the row.
export async function claimMenuSlug(
  client: any, // supabase-js or the tests' fake
  userId: string,
  slug: string,
  signal: AbortSignal,
  rereadTimeoutMs = 10000
): Promise<MenuSlugResult> {
  if (!userId || !slug) return { status: 'failed' };
  const { data, error } = await client.from('visual_configs').select('user_id')
    .eq('menu_slug', slug).neq('user_id', userId).limit(1).abortSignal(signal);
  if (error) return { status: 'failed' };
  if (data?.length) return { status: 'taken' };
  const { error: saveError } = await client.from('visual_configs')
    .upsert({ user_id: userId, menu_slug: slug }, { onConflict: 'user_id' }).abortSignal(signal);
  if (!saveError) return { status: 'saved' };
  if (saveError.code === '23505') return { status: 'taken' };

  // The answer may have been lost after the database saved it. `signal` may
  // already be aborted, so the check has its own time limit.
  const reread = new AbortController();
  const timer = setTimeout(() => reread.abort(), rereadTimeoutMs);
  try {
    const { data: rows, error: rereadError } = await client.from('visual_configs').select('menu_slug')
      .eq('user_id', userId).limit(1).abortSignal(reread.signal);
    if (rereadError) return { status: 'unconfirmed' };
    const current: string = rows?.[0]?.menu_slug || '';
    return current === slug ? { status: 'saved' } : { status: 'failed', current };
  } finally {
    clearTimeout(timer);
  }
}
