import { storefrontCatalog } from '../../server/inventory/catalog.ts';
import { getCatalogIndex } from '../../server/chat/catalog.ts';
import { savedOffers, snapshotDate } from '../../src/data/inventory-snapshot.ts';
import type { PagesContext } from '../../server/http/runtime.ts';
import { jsonResponse, logServerEvent } from '../../server/http/response.ts';

export async function onRequestGet({ env, data }: PagesContext) {
  const traceId = String(data.traceId);
  try {
    const { products } = await storefrontCatalog(env);
    return jsonResponse(products.map(p => [p.slug, p.priceKes, p.inStock, p.category, ...("detail" in p ? [p.detail] : [])]), 200, traceId);
  } catch (error) {
    if (env.INVENTORY_ENABLED !== 'true' || env.CATALOGUE_ENABLED === 'true' ||
      !(error instanceof Error && 'status' in error && error.status === 402)) throw error;
    logServerEvent('warn', traceId, 'inventory_quota_fallback', { snapshotDate });
    const offers = getCatalogIndex().products.map(product => {
      const offer = savedOffers.get(product.slug) ?? product;
      return [product.slug, offer.priceKes, offer.inStock, product.category];
    });
    return jsonResponse({ snapshotDate, offers }, 200, traceId);
  }
}
