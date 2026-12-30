import { mkdir, readFile } from 'node:fs/promises';
import { dirname, resolve, sep } from 'node:path';
import sharp from 'sharp';

const [manifest] = process.argv.slice(2);
if (!manifest) throw new Error('Usage: node scripts/import-product-media.mjs upload-manifest.json');

const source = resolve('product drop');
const target = resolve('public/product-images');
const entries = JSON.parse(await readFile(manifest, 'utf8'));
for (const { source_path: relative, storage_key: key } of entries) {
  const input = resolve(source, relative);
  if (!input.startsWith(source + sep) || !/^[a-z0-9_-]+(?:\/[a-z0-9_-]+)+\.webp$/.test(key)) {
    throw new Error(`Invalid product image mapping: ${relative} → ${key}`);
  }
  const output = resolve(target, key);
  await mkdir(dirname(output), { recursive: true });
  await sharp(input).rotate().resize(900, 900, { fit: 'inside', withoutEnlargement: true })
    .webp({ quality: 80 }).toFile(output);
}
console.log(`Prepared ${entries.length} product photos for Pages.`);
