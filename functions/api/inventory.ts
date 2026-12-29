import { storefrontCatalog } from '../../server/inventory/catalog.ts';
import type { PagesContext } from '../../server/http/runtime.ts';
import { jsonResponse } from '../../server/http/response.ts';

export async function onRequestGet({ env, data }: PagesContext) {
  const { products } = await storefrontCatalog(env);
  return jsonResponse(products.map(p => [p.slug, p.priceKes, p.inStock, p.category, ...("detail" in p ? [p.detail] : [])]), 200, String(data.traceId));
}
