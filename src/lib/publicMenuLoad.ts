import type { SupabaseClient } from '@supabase/supabase-js';

// Loading of a public menu link (?menu=<slug>), kept free of './supabase' (the
// client comes as a parameter) so scripts/test-promessas.ts can exercise it.

export interface PublicMenuRows {
  config: any;
  categories: any[];
  products: any[];
  coupons: any[];
}

// null ONLY when no restaurant uses this slug. Any failure reading the
// restaurant, its categories or its products throws: a customer must never be
// told the link doesn't exist, or see an empty menu, because the connection
// dropped. Coupons are optional: without them the menu still sells.
// The client's own retries are off because loadWithRetry already retries.
export async function fetchPublicMenuRows(client: SupabaseClient, slug: string, signal: AbortSignal): Promise<PublicMenuRows | null> {
  const { data: config, error: configError } = await client
    .from('visual_configs')
    .select('*')
    .eq('menu_slug', slug)
    .retry(false)
    .abortSignal(signal)
    .maybeSingle();
  if (configError) throw new Error(`Falha ao abrir o cardápio: ${configError.message}`);
  if (!config) return null;

  const userId = config.user_id as string;
  const [categoriesRes, productsRes, couponsRes] = await Promise.all([
    client.from('categories').select('*').eq('user_id', userId).retry(false).abortSignal(signal),
    // Real ordering is per-category (category_display_order) and applied
    // client-side wherever products are filtered down to one category — a
    // flat cross-category order-by can't reflect that. This just keeps the
    // base fetch stable/insertion-ordered.
    // Trashed products never reach the public menu (RLS hides them from
    // anon too, but the owner previewing their own link reads as owner).
    client.from('products').select('*').eq('user_id', userId).is('deleted_at', null).order('created_at', { ascending: true }).retry(false).abortSignal(signal),
    client.from('coupons').select('*').eq('user_id', userId).eq('active', true).retry(false).abortSignal(signal)
  ]);
  if (categoriesRes.error) throw new Error(`Falha ao carregar as categorias: ${categoriesRes.error.message}`);
  if (productsRes.error) throw new Error(`Falha ao carregar os produtos: ${productsRes.error.message}`);
  if (couponsRes.error) console.warn('Cardápio aberto sem os cupons:', couponsRes.error.message);

  return {
    config,
    categories: categoriesRes.data || [],
    products: productsRes.data || [],
    coupons: couponsRes.data || []
  };
}

export const PUBLIC_MENU_RETRY_DELAYS_MS = [1000, 3000];
// Generous on purpose: menus carry the photos inside the data, so a slow phone
// connection can take long and still get there.
export const PUBLIC_MENU_TIMEOUT_MS = 60000;

// Tries once plus one retry per delay, and always settles within totalMs, even
// if a request hangs. Rejects with the last error. `signal` cancels it all.
export async function loadWithRetry<T>(
  load: (signal: AbortSignal) => Promise<T>,
  { delaysMs = PUBLIC_MENU_RETRY_DELAYS_MS, totalMs = PUBLIC_MENU_TIMEOUT_MS, signal }: { delaysMs?: number[]; totalMs?: number; signal?: AbortSignal } = {}
): Promise<T> {
  const controller = new AbortController();
  let stop: (reason: Error) => void = () => {};
  const stopped = new Promise<never>((_, reject) => { stop = reject; });
  stopped.catch(() => {});
  const abort = (message: string) => {
    stop(new Error(message));
    controller.abort();
  };
  const onCancel = () => abort('Carregamento cancelado.');
  if (signal?.aborted) onCancel();
  signal?.addEventListener('abort', onCancel);
  const timer = setTimeout(() => abort('Tempo esgotado ao carregar.'), totalMs);
  try {
    for (let attempt = 0; ; attempt++) {
      try {
        return await Promise.race([stopped, load(controller.signal)]);
      } catch (err) {
        if (controller.signal.aborted || attempt >= delaysMs.length) throw err;
        await Promise.race([stopped, new Promise(resolve => setTimeout(resolve, delaysMs[attempt]))]);
      }
    }
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', onCancel);
  }
}
