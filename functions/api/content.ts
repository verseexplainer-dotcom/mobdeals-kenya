import { rpc } from '../../server/inventory/catalog.ts';
import { jsonResponse } from '../../server/http/response.ts';
import type { PagesContext } from '../../server/http/runtime.ts';

const shop='https://shop.mobdeals.co.ke';
const marketing='https://mobdeals.co.ke';
const escape=(value:string)=>value.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
type Card = { slug:string; kind:string; title:string; body:string; link:string; cta:string; image:string; seoTitle:string; description:string };

export async function onRequestGet({request,env,data}:PagesContext) {
  const url=new URL(request.url), site=url.searchParams.get('site'), item=url.searchParams.get('slug');
  const headers = new Headers({'Access-Control-Allow-Origin':marketing,'Cache-Control':'public, max-age=60'});
  if (!site || !['shop','marketing'].includes(site) || (item!==null && !/^[a-z0-9-]{1,90}$/.test(item))) return new Response(null,{status:400});
  if (env.CONTENT_ENABLED!=='true') return new Response(null,{status:item ? 404 : 204,headers});
  const rows:Card[]=await rpc(env,'content_live',{site,item},fetch);
  const cards=rows.map(row=>({...row,image:row.image ? env.SUPABASE_URL+'/storage/v1/object/public/product-images/'+row.image : ''}));
  if (!item) return jsonResponse(cards,200,String(data.traceId),headers);
  const card=cards[0];
  if (!card) return new Response('Page unavailable',{status:404});
  const title=escape(card.seoTitle || card.title), description=escape(card.description || card.body.slice(0,160));
  const origin=site==='shop' ? shop : marketing;
  headers.set('Content-Type','text/html; charset=utf-8');
  headers.set('Content-Security-Policy',"default-src 'none'; img-src https:; style-src 'self'; frame-ancestors 'none'; base-uri 'none'");
  return new Response(`<!doctype html><html lang="en-KE"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
    <title>${title}</title><meta name="description" content="${description}"><meta property="og:title" content="${title}">
    <meta property="og:description" content="${description}">${card.image ? '<meta property="og:image" content="'+escape(card.image)+'">' : ''}
    <link rel="canonical" href="${shop}/api/content?site=${site}&amp;slug=${item}"><link rel="stylesheet" href="/publication.css"></head>
    <body><main><a href="${origin}"><img width="160" src="/images/landing/mobdeals.webp" alt="MobDeals Kenya"></a>
    <h1>${escape(card.title)}</h1>${card.image ? '<img class="cover" alt="" src="'+escape(card.image)+'">' : ''}
    <p>${escape(card.body)}</p>${card.link ? '<a class="cta" href="'+shop+escape(card.link)+'">'+escape(card.cta)+'</a>' : ''}
    <footer><a href="${origin}">Back to MobDeals Kenya</a></footer></main></body></html>`,{headers});
}
