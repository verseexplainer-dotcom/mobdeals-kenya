import { getCollection } from 'astro:content';
import { cataloguePages } from '@lib/products/catalogue';
import { siteConfig } from '@config/site';
import { getAllProducts } from '@data/products';
import { usableProductImages } from '@lib/products/images';
import { brandProfiles } from '@data/support';

export const prerender = true;

const escapeXml = (value: string): string => value
  .replaceAll('&', '&amp;')
  .replaceAll('<', '&lt;')
  .replaceAll('>', '&gt;')
  .replaceAll('"', '&quot;')
  .replaceAll("'", '&apos;');

export async function GET() {
  const origin = (siteConfig.siteUrl || 'https://shop.mobdeals.co.ke').replace(/\/$/, '');
  const guides = (await getCollection('guides')).filter((guide) => !guide.data.draft);
  const images = new Map(getAllProducts().map(product => [
    '/products/' + product.slug, usableProductImages(product.images)
  ]));
  const entries = [
    '/',
    ...cataloguePages().map(item => item.pathname),
    '/brands',
    '/business',
    '/contact',
    '/delivery',
    '/store',
    '/warranty',
    '/blog',
    ...brandProfiles.map((brand) => `/brands/${brand.slug}`),
    ...images.keys(),
    ...guides.map((guide) => `/blog/${guide.id}`)
  ];

  const uniqueEntries = Array.from(new Set(entries));
  const urls = uniqueEntries.map((path) => {
    const location = new URL(path, `${origin}/`).toString();
    const media = (images.get(path) ?? []).map(({ src }) =>
      `\n    <image:image><image:loc>${escapeXml(new URL(src, origin).href)}</image:loc></image:image>`
    ).join('');
    return `  <url>\n    <loc>${escapeXml(location)}</loc>${media}\n  </url>`;
  });

  const body = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:image="http://www.google.com/schemas/sitemap-image/1.1">\n${urls.join('\n')}\n</urlset>\n`;

  return new Response(body, {
    headers: {
      'Content-Type': 'application/xml; charset=utf-8',
      'Cache-Control': 'public, max-age=3600'
    }
  });
}
