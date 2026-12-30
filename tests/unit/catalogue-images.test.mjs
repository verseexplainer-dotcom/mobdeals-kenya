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
