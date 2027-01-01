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

export type MenuSlugResult = 'saved' | 'taken' | 'failed';

// Checked before saving because the migrations have no unique rule on
// menu_slug: two restaurants on one link would close the menu of BOTH (the
// public page expects a single row). If the database does have that rule, it
// answers 23505. Writes only the link, so nothing else on the row is touched.
export async function claimMenuSlug(
  client: any, // supabase-js or the tests' fake
  userId: string,
  slug: string,
  signal: AbortSignal
): Promise<MenuSlugResult> {
  if (!userId || !slug) return 'failed';
  const { data, error } = await client.from('visual_configs').select('user_id')
    .eq('menu_slug', slug).neq('user_id', userId).limit(1).abortSignal(signal);
  if (error) return 'failed';
  if (data?.length) return 'taken';
  const { error: saveError } = await client.from('visual_configs')
    .upsert({ user_id: userId, menu_slug: slug }, { onConflict: 'user_id' }).abortSignal(signal);
  if (saveError) return saveError.code === '23505' ? 'taken' : 'failed';
  return 'saved';
}
