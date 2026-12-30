import { existsSync } from 'node:fs';
import { basename, resolve } from 'node:path';
import type { ProductImage } from './types';

const root = basename(process.cwd()) === 'marketing' ? '..' : '.';
const directory = resolve(root, 'public/product-images');

export function catalogueImages(images: ProductImage[]): ProductImage[] {
  return images.flatMap((image, index) => {
    const key = image.storageKey;
    if (!key) return [image];
    if (!/^[a-z0-9_-]+(?:\/[a-z0-9_-]+)+\.webp$/.test(key)) {
      throw new Error(`Invalid product image key: ${key}`);
    }
    if (!existsSync(resolve(directory, key))) {
      if (index === 0) throw new Error(`Missing primary product photo: ${key}. Run scripts/import-product-media.mjs.`);
      return [];
    }
    return [{ ...image, src: `/product-images/${key}` }];
  });
}
