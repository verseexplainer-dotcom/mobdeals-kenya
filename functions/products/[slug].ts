import { rpc, shopMedia, type PublishedChange } from '../../server/inventory/catalog.ts';
import { isAllowedHost } from '../../server/http/security.ts';
import type { PagesContext } from '../../server/http/runtime.ts';
import { getPolicyIndex } from '../../server/chat/catalog.ts';

const escape = (text: string) => text.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;').replaceAll("'",'&#39;');

export function renderProduct(shell: string, row: PublishedChange) {
  const p = row.detail!;
  const url = 'https://shop.mobdeals.co.ke/products/' + row.slug;
  const price = { amount: row.priceKes, currency: 'KES', compareAtAmount: p.compareAtKes };
  const cart = { id: p.id, name:p.name, image:p.image, slug: row.slug, category:p.category, brand:p.brand, price };
  const schema = { '@context':'https://schema.org','@type':'Product', name:p.name, sku:p.id, image:row.images,
    description:row.description, url, offers:{ '@type':'Offer', url, price:row.priceKes, priceCurrency:'KES',
      availability:'https://schema.org/' + (row.inStock ? 'InStock' : 'OutOfStock') } };
  const values: Record<string,string> = {
    NAME:p.name, TITLE:row.seoTitle || p.name, SUMMARY:row.seoDescription || row.description?.slice(0,160) || p.name,
    DESCRIPTION:row.description || '', SPECS:p.specs || '', WARRANTY:p.warranty || 'Confirm with us',
    SLUG:row.slug, SKU:p.id, BRAND:p.brand, CATEGORY:p.category, CONDITION:p.condition,
    PHOTO:p.image, URL:url, STOCK:row.inStock ? 'In stock' : 'Out of stock', PRICE:String(row.priceKes),
    MONEY:new Intl.NumberFormat('en-KE',{style:'currency',currency:'KES',maximumFractionDigits:0}).format(row.priceKes),
    CART:JSON.stringify(cart), WHATSAPP:'https://wa.me/' + getPolicyIndex().store.whatsappNumber + '?text=' +
      encodeURIComponent('Please confirm price and availability for ' + p.name + ' ' + url)
  };
  const thumbs = (row.images ?? []).map((src,i) =>
    '<button type="button" aria-label="Photo ' + (i+1) + '"><img loading="lazy" src="' + escape(src) + '" width="68" height="68" alt=""></button>').join('');
  return shell.replaceAll('https://shop.mobdeals.co.ke/MD_ITEM_PHOTO','MD_ITEM_PHOTO')
    .replace('"MD_ITEM_SCHEMA"','MD_ITEM_SCHEMA').replace(/MD_ITEM_([A-Z]+)/g, (_,key) => {
    if (key === 'THUMBS') return thumbs;
    if (key === 'SCHEMA') return JSON.stringify(schema).replaceAll('<','\\u003c');
    return escape(values[key] ?? '');
  });
}

type Context = PagesContext & { env: { ASSETS: { fetch(request: Request): Promise<Response> } } };
export async function onRequestGet({ env,request,next }: Context) {
  if (env.CATALOGUE_ENABLED !== 'true') return next();
  const url = new URL(request.url);
  const slug = url.pathname.split('/')[2];
  if (!isAllowedHost(url.hostname,env) || !/^[a-z0-9]+(-[a-z0-9]+)*$/.test(slug)) return new Response(null,{status:404});
  try {
    const [row]: PublishedChange[] = await rpc(env,'catalogue_changes',{ item:slug },fetch);
    if (row && !row.visible) return new Response('Product unavailable',{status:404,headers:{'Cache-Control':'no-store'}});
    if (!row?.detail) return next();
    const shell = await env.ASSETS.fetch(new Request(new URL('/catalogue-item',url)));
    if (!shell.ok) throw Error();
    return new Response(renderProduct(await shell.text(),shopMedia(row,env)),{headers:{
      'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'
    }});
  } catch {
    return new Response('Unable to verify this product. Please try again.',{status:503,headers:{'Retry-After':'30'}});
  }
}
