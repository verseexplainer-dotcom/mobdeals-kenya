import { shopPhotos } from '../generated/shop-photos.mjs';
import { getCatalogIndex, getCatalogProductBySlug } from '../chat/catalog.ts';
import type { PagesEnv } from '../http/runtime.ts';

interface Edit {
  slug: string;
  revision: number;
  price_kes: number;
  in_stock: boolean;
  edited_at: string;
}

export async function rpc(env: PagesEnv, name: string, body: object, fetchImpl: typeof fetch) {
  const key = env.SUPABASE_SERVICE_ROLE_KEY;
  if (!key || !env.SUPABASE_URL) throw new Error('Inventory not configured');
  const response = await fetchImpl(env.SUPABASE_URL + '/rest/v1/rpc/' + name, {
    method: 'POST',
    headers: { apikey: key, Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' },
    body: JSON.stringify(body), signal: AbortSignal.timeout(4500)
  });
  if (!response.ok) throw Object.assign(new Error('Inventory unavailable'), { status: response.status });
  return response.json();
}

export async function liveCatalog(env: PagesEnv, fetchImpl = fetch) {
  const rows = await rpc(env, 'inventory_latest', {}, fetchImpl) as Edit[];
  const changes = new Map(rows.map(row => [row.slug, row]));
  const base = getCatalogIndex();
  const products = base.products.map(product => {
    const edit = changes.get(product.slug);
    return {
      ...product,
      compareAtKes: product.compareAtKes && product.compareAtKes > (edit?.price_kes ?? product.priceKes)
        ? product.compareAtKes : null,
      revision: edit?.revision ?? 0,
      updated: edit?.edited_at ?? null,
      priceKes: edit?.price_kes ?? product.priceKes,
      inStock: edit?.in_stock ?? product.inStock,
      availabilityNote: edit && !edit.in_stock ? 'Out of stock' : product.availabilityNote
    };
  });
  return { ...base, products };
}

// Keep standalone shop deployments usable until the database migration is enabled.
export async function storefrontCatalog(env: PagesEnv, fetchImpl = fetch) {
  if (env.CATALOGUE_ENABLED === 'true') return publishedCatalog(env, fetchImpl);
  return env.INVENTORY_ENABLED === 'true' ? liveCatalog(env, fetchImpl) : getCatalogIndex();
}

export async function saveInventory(env: PagesEnv, body: Record<string, unknown>, fetchImpl = fetch) {
  const { slug, revision, priceKes, inStock } = body;
  if (typeof slug !== 'string' || !getCatalogProductBySlug(slug) ||
    typeof priceKes !== 'number' || !Number.isInteger(priceKes) || priceKes < 1 || priceKes > 2147483647 ||
    typeof revision !== 'number' || !Number.isInteger(revision) || revision < 0 || revision >= 2147483647 ||
    typeof inStock !== 'boolean') return 400;
  const next = await rpc(env, 'inventory_save', {
    item_slug: slug, expected_revision: revision, amount: priceKes, available: inStock
  }, fetchImpl);
  if (next === null) return 409;
  if (next !== revision + 1) throw new Error('Save not confirmed');
  return 200;
}

export interface PublishedChange {
  slug: string;
  visible: boolean;
  priceKes: number;
  revision: number;
  updated: string;
  inStock: boolean;
  detail: null | {
    id: string; name: string; category: string; brand: string; condition: string;
    featured: boolean; warranty: string; specs: string; image: string; compareAtKes: number | null;
  };
  description?: string;
  seoTitle?: string;
  seoDescription?: string;
  images?: string[];
}

// A price change must not move existing photos back onto metered Storage.
// Newly uploaded objects have no Pages copy until a later media import.
export function shopMedia(row: PublishedChange, env: PagesEnv): PublishedChange {
  if (!row.detail || !env.SUPABASE_URL) return row;
  const base = env.SUPABASE_URL + '/storage/v1/object/public/product-images/';
  const photo = (src: string) => {
    if (!src?.startsWith(base)) return src;
    const key = src.slice(base.length);
    return shopPhotos.has(key) ? 'https://shop.mobdeals.co.ke/product-images/' + key : src;
  };
  return { ...row, detail: { ...row.detail, image: photo(row.detail.image) }, images: row.images?.map(photo) };
}

async function publishedCatalog(env: PagesEnv, backend: typeof fetch) {
  const changes: PublishedChange[] = await rpc(env, 'catalogue_changes', {}, backend);
  const base = getCatalogIndex();
  const bySlug = new Map(base.products.map(p => [p.slug,p]));
  for (const row of changes) {
    const { slug, detail, priceKes, inStock } = shopMedia(row, env);
    const original = bySlug.get(slug);
    if (!row.visible) { bySlug.delete(slug); continue; }
    const product = detail ? {
      ...detail, slug, conditionLabel: detail.condition, warranty: detail.warranty || '',
      specsSummary: (detail.specs || '').split(/[;|\n]/).map(s => s.trim()).filter(Boolean), highlights: [],
      detail
    } : original;
    if (!product) continue;
    bySlug.set(slug, { ...product, priceKes, inStock,
      compareAtKes: (product.compareAtKes ?? 0) > priceKes ? product.compareAtKes : null,
      availabilityNote: inStock ? 'In stock' : 'Out of stock' });
  }
  return { ...base, productCount: bySlug.size, products: [...bySlug.values()] };
}
