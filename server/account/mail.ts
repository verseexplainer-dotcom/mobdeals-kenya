import type { PagesEnv } from '../http/runtime.ts';
import { hmacSha256Hex } from '../http/security.ts';
import type { CatalogProduct } from '../chat/catalog.ts';

export async function sendEmail(env: PagesEnv, to: string, subject: string, text: string, event: string, fetchImpl = fetch) {
  const key = await hmacSha256Hex(env.CONTACT_HMAC_KEY!, JSON.stringify([event, to]));
  const result = await fetchImpl('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: 'Bearer ' + env.RESEND_API_KEY,
      'Idempotency-Key': key
    },
    body: JSON.stringify({ from: env.RESEND_FROM, to: [to], subject, text }),
    signal: AbortSignal.timeout(5000)
  });
  if (!result.ok || !(await result.json() as { id?: string }).id) throw new Error('Email unavailable');
}

export function orderSummary(items: unknown, products: CatalogProduct[]) {
  if (!Array.isArray(items) || !items.length || items.length > 25) return null;
  const lines = [];
  let total = 0;
  for (const item of items) {
    const product = typeof item?.slug === 'string' && products.find(p => p.slug === item.slug);
    if (!product || !product.inStock || !Number.isInteger(item.quantity) || item.quantity < 1 || item.quantity > 99) return null;
    const amount = item.quantity * product.priceKes;
    lines.push(item.quantity + ' × ' + product.name + ' — KES ' + amount.toLocaleString('en-KE'));
    total += amount;
  }
  return [
    'Here is your WhatsApp order request from MobDeals Kenya.', '',
    ...lines, '', 'Estimated total: KES ' + total.toLocaleString('en-KE'),
    'Send the WhatsApp message to our team to confirm availability, condition and delivery costs.',
    'This copy does not confirm an order or reserve stock.'
  ].join('\n');
}
