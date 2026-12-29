import { slugPattern } from '../../admin/public/products.js';

function clean(value:unknown,max:number,required=false) {
  if (typeof value!=='string' || value.length>max || (required && !value.trim())) throw Error();
  return value.trim();
}
function date(value:unknown) {
  return value ? new Date(clean(value,40)).toISOString() : null;
}

export function contentPayload(source: Record<string,unknown>) {
  const slug=clean(source.slug,90,true), status=clean(source.status,12), audience=clean(source.audience,12);
  const kind=clean(source.kind,16), revision=source.revision, priority=source.priority;
  if (!slugPattern.test(slug) || !['shop','marketing','both'].includes(audience) ||
      !['draft','published','scheduled','archived'].includes(status) ||
      !['banner','promotion','article','page','faq','testimonial'].includes(kind) ||
      typeof revision!=='number' || !Number.isInteger(revision) || revision<0 ||
      typeof priority!=='number' || !Number.isInteger(priority) || priority<0 || priority>999) throw Error();
  const image=clean(source.image,150), link=clean(source.link,400), cta=clean(source.cta,60);
  if (image && !/^admin\/[a-f0-9-]{36}\.webp$/.test(image)) throw Error();
  if (Boolean(link)!==Boolean(cta) || (link && !/^\/(?!\/)[a-zA-Z0-9_?&=%/#.-]*$/.test(link))) throw Error();
  const startsAt=status==='scheduled' ? date(source.startsAt) : null, endsAt=date(source.endsAt);
  if ((status==='scheduled' && !startsAt) || (startsAt && endsAt && endsAt<=startsAt)) throw Error();
  return { slug,status,audience,revision,startsAt,endsAt,block:{
    kind,priority,link,cta,image,title:clean(source.title,140,true),
    body:clean(source.body,['article','page'].includes(kind) ? 16000 : 700,true),
    seoTitle:clean(source.seoTitle,150),description:clean(source.description,300)
  }};
}
