import assert from 'node:assert/strict';
import { test } from 'node:test';
import { catalogueImages } from '../../src/lib/products/catalogue-images.ts';

const primary = { storageKey: 'laptop/hp-elitebook-840-g6-8th-gen/01.webp', src: '', alt: 'HP EliteBook 840 G6' };
const missing = { ...primary, storageKey: 'laptop/not-in-catalogue/02.webp' };

test('catalogue photos use Pages without Supabase and skip missing thumbnails', () => {
  assert.deepEqual(catalogueImages([primary, missing]), [
    { ...primary, src: '/product-images/' + primary.storageKey }
  ]);
});

test('missing or unsafe primary photos stop the build', () => {
  assert.throws(() => catalogueImages([missing]), /Missing primary product photo/);
  assert.throws(() => catalogueImages([{ ...primary, storageKey: '../secret.webp' }]), /Invalid product image key/);
});

test('managed inventory and product pages keep verified photos on Pages and new uploads on Storage', async () => {
  const { shopMedia, storefrontCatalog } = await import('../../server/inventory/catalog.ts');
  const env = { SUPABASE_URL:'https://example.test', SUPABASE_SERVICE_ROLE_KEY:'test', CATALOGUE_ENABLED:'true' };
  const base = env.SUPABASE_URL + '/storage/v1/object/public/product-images/';
  const source = base + primary.storageKey;
  const uploaded = base + 'admin/new-image.webp';
  const expected = 'https://shop.mobdeals.co.ke/product-images/' + primary.storageKey;
  const row = {slug:'edited-item', visible:true, inStock:true, priceKes:5000, detail:{image:source}, images:[source,uploaded]};
  const result = shopMedia(row,env);
  assert.deepEqual(result.images, [expected,uploaded]);
  assert.equal(result.detail.image, expected);
  assert.equal(row.detail.image, source);
  const data = await storefrontCatalog(env,async () => Response.json([row]));
  assert.equal(data.products.find(p => p.slug === row.slug).detail.image, expected);
});
