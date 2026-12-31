import assert from 'node:assert/strict';
import { test } from 'node:test';
import { onRequestGet } from '../../functions/api/inventory.ts';
import { savedOffers, withSavedOffer } from '../../src/data/inventory-snapshot.ts';
import { getCatalogIndex, getCatalogProductBySlug } from '../../server/chat/catalog.ts';

const env = {
  INVENTORY_ENABLED: 'true', SUPABASE_URL: 'https://test.invalid', SUPABASE_SERVICE_ROLE_KEY: 'test'
};
const data = { traceId: 'test' };

test('a quota outage returns only public, clearly marked offers and retries live on recovery', async context => {
  const [slug, saved] = savedOffers.entries().next().value;
  const base = getCatalogProductBySlug(slug);
  const backend = context.mock.method(globalThis, 'fetch', async () => new Response(null, { status: 402 }));
  const response = await onRequestGet({ env, data });
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('cache-control'), 'no-store');
  const snapshot = await response.json();
  assert.match(snapshot.snapshotDate, /^\d{4}-\d{2}-\d{2}$/);
  assert.equal(snapshot.offers.length, getCatalogIndex().products.length);
  for (const [key, offer] of savedOffers) {
    const original = getCatalogProductBySlug(key);
    assert.ok(original, key);
    assert.deepEqual(snapshot.offers.find(row => row[0] === key), [key, offer.priceKes, offer.inStock, original.category]);
  }
  backend.mock.mockImplementation(async () => Response.json([
    { slug, price_kes: saved.priceKes + 1, in_stock: !saved.inStock, revision: 1 }
  ]));
  const live = await (await onRequestGet({ env, data })).json();
  assert.deepEqual(live.find(row => row[0] === slug), [slug, saved.priceKes + 1, !saved.inStock, base.category]);
});

test('do not mask unrelated errors or re-publish items from a managed catalogue', async context => {
  const backend = context.mock.method(globalThis, 'fetch', async () => new Response(null, { status: 403 }));
  await assert.rejects(onRequestGet({ env, data }), { status: 403 });
  backend.mock.mockImplementation(async () => new Response(null, { status: 402 }));
  await assert.rejects(onRequestGet({ env: { ...env, CATALOGUE_ENABLED: 'true' }, data }), { status: 402 });
});

test('saved prices update matching description amounts without rewriting unrelated amounts', () => {
  const [slug, saved] = savedOffers.entries().next().value;
  const product = { slug, price: { amount: 1200 }, description: 'KES 1,200', descriptionHtml: 'KSh 1,200 plus KES 100' };
  const updated = withSavedOffer(product);
  const money = 'KES ' + saved.priceKes.toLocaleString('en-KE');
  assert.equal(updated.price.amount, saved.priceKes);
  assert.equal(updated.description, money);
  assert.equal(updated.descriptionHtml, money + ' plus KES 100');
  assert.equal(product.price.amount, 1200);
});
