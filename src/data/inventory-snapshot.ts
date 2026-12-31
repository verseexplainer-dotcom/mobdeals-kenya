import type { Product } from '../lib/products/types';

export const snapshotDate = '2026-12-30';
export const savedOffers = new Map<string, { priceKes: number; inStock: boolean }>([
  ['apple-macbook-air-2015-256gb-storage', { priceKes: 26000, inStock: false }],
  ['dell-5300-8th-touch-x360-8th-gen', { priceKes: 26200, inStock: true }],
  ['dell-5430-11th-gen', { priceKes: 33500, inStock: false }],
  ['hp-1040-g5-8th-x360-touch-8th-gen', { priceKes: 39550, inStock: true }],
  ['hp-1040-g8-11th-x360-touch-11th-gen', { priceKes: 64500, inStock: true }],
  ['hp-1040-g8-11th-x360-touch-11th-gen-2', { priceKes: 68580, inStock: true }],
  ['hp-830-g7-10th-gen', { priceKes: 40875, inStock: true }],
  ['hp-elitebook-1040-g8-11th-gen', { priceKes: 71930, inStock: true }],
  ['hp-elitebook-840-g3-6th-gen-2', { priceKes: 26355, inStock: true }],
  ['hp-elitebook-840-g3-6th-gen-4', { priceKes: 27500, inStock: true }],
  ['hp-elitebook-840-g6-8th-gen', { priceKes: 31000, inStock: true }],
  ['hp-elitebook-x360-1040-g8-11th-gen', { priceKes: 79060, inStock: false }],
  ['hp-probook-640-g2-6th-gen', { priceKes: 22500, inStock: true }],
  ['lenovo-t470-6th-gen-2', { priceKes: 28000, inStock: false }],
  ['lenovo-thinkpad-t470s-7th-gen', { priceKes: 25000, inStock: true }],
  ['lenovo-thinkpad-x1-carbon-gen-8-10th-gen', { priceKes: 43000, inStock: false }],
  ['lenovo-thinkpad-x1-carbon-gen-8-10th-gen-2', { priceKes: 38500, inStock: true }],
  ['lenovo-x13-yoga-10th-gen', { priceKes: 47500, inStock: false }],
  ['lenovo-yoga-x13-10th-x360-touch-10th-gen-3', { priceKes: 46785, inStock: true }],
  ['starlink-mini-available', { priceKes: 33500, inStock: false }]
]);

export function withSavedOffer(product: Product): Product {
  const saved = savedOffers.get(product.slug);
  if (!saved) return product;
  const updatePrice = (text: string) => text.replace(/(?:KES|KSh)\s*[\d,]+/gi, amount =>
    Number(amount.replace(/\D/g, '')) === product.price.amount
      ? 'KES ' + saved.priceKes.toLocaleString('en-KE') : amount);
  return {
    ...product,
    price: { ...product.price, amount: saved.priceKes },
    inStock: saved.inStock,
    availabilityNote: saved.inStock ? 'Confirm price and availability on WhatsApp.' : 'Last listed as out of stock.',
    description: updatePrice(product.description),
    descriptionHtml: product.descriptionHtml && updatePrice(product.descriptionHtml)
  };
}
