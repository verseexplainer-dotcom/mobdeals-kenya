import { emailAddress, type Role } from './permissions.ts';
import { salesInput } from './sales.ts';
import { contentPayload } from './content.ts';
import { customerDetails, documentDefaults, quotePayload } from './quotations.ts';
import { batchError, slugPattern } from '../../admin/public/products.js';
import type { PagesEnv } from '../http/runtime.ts';
import { rpc } from './catalog.ts';

export async function operations(env: PagesEnv, body: Record<string, unknown>, actor: string, backend: typeof fetch, role: Role) {
  const { action, slug, items } = body;
  const call = (name: string, input: object) => rpc(env, name, input, backend);
  const media = env.SUPABASE_URL + '/storage/v1/object/public/product-images/';
  const invalid = (message = 'Check your entries') => ({ status: 400, data: { message } });
  const ok = (data: object) => ({ status: 200, data });
  const staff=role==='owner' && env.STAFF_ENABLED==='true';
  if (staff && action==='staffChange') {
    const address=emailAddress(body.email);
    const {permission,revision}=body;
    if (!address || address===actor || typeof permission!=='string' || !['sales','inventory','content','revoked'].includes(permission) ||
        typeof revision!=='number' || !Number.isSafeInteger(revision) || revision<0) return invalid('Check staff email and permission.');
    return ok({revision:await call('staff_change',{address,expected:revision,access_level:permission,operator_email:actor})});
  }
  if (staff && (action==='activity' || action==='staffList')) {
    const offset=body.offset ?? 0;
    if (typeof offset!=='number' || !Number.isSafeInteger(offset) || offset<0) return invalid();
    return ok({rows:await call(action==='activity'?'admin_activity':'staff_directory',{skip_rows:offset})});
  }
  const content = env.CONTENT_ENABLED === 'true' && (role==='owner' || role==='content');
  if (content && action === 'contentList') {
    const { offset } = body;
    if (offset != null && (!Number.isSafeInteger(offset) || Number(offset)<0)) return invalid();
    return ok({ rows: await call('content_history',{params:{slug,offset}}) });
  }
  if (content && action === 'contentSave') {
    let doc;
    try { doc=contentPayload(body.doc as Record<string,unknown>); }
    catch { return invalid('Check slug, text length, schedule and paired link label and shop path.'); }
    return ok({ revision:await call('content_save',{doc,editor:actor}) });
  }
  const quotations = env.QUOTATIONS_ENABLED === 'true' && (role==='owner' || role==='sales');
  const sales=quotations && env.SALES_ENABLED==='true';
  if (action==='report' && role!=='owner') return {status:403,data:{}};
  if (sales && ['orderCreate','orderEvent','salesRead','report','interaction'].includes(String(action))) {
    let input;
    try { input=salesInput(action,body.doc as Record<string,unknown>); }
    catch { return invalid('Check dates, amounts, delivery details and required fields.'); }
    const args='doc' in input.args ? {...input.args,operator_email:actor} : input.args;
    return ok({result:await call(input.name,args)});
  }
  if (quotations && action==='customerSave') {
    if (typeof body.id!=='string' || !/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(body.id)) return invalid();
    let details,previous;
    try {
      details=customerDetails(body.customer as Record<string,unknown>);
      previous=body.previous===null ? null : customerDetails(body.previous as Record<string,unknown>);
    } catch { return invalid('Check the customer name, type and email.'); }
    return ok({id:await call('customer_save',{customer_key:body.id,details,previous,operator_email:actor})});
  }
  if (quotations && action==='settingsRead') return ok({settings:await call('document_settings',{})});
  if (quotations && role==='owner' && action==='settingsSave') {
    if (!Number.isSafeInteger(body.revision) || Number(body.revision)<0) return invalid();
    let details;
    try { details=documentDefaults(body.settings as Record<string,unknown>); }
    catch { return invalid('Check validity, VAT and the length of your terms.'); }
    return ok({revision:await call('settings_save',{expected:body.revision,details,operator_email:actor})});
  }
  if (quotations && action === 'quoteRead') {
    const { id, customerId, q, kind, offset } = body;
    if (typeof q === 'string' && q.length > 200) return invalid();
    return ok({ result: await call('quote_read',{ params:{ id,customerId,q,kind,offset } }) });
  }
  if (quotations && action === 'quoteWrite') {
    let doc;
    try { doc = quotePayload(body.doc as Record<string,unknown>); }
    catch { return invalid('Check customer, dates, tax, quantities and discounts.'); }
    const id = await call('quote_write',{ doc, actor_email:actor });
    if (id !== doc.id) throw Error();
    return ok({ id });
  }
  if (action === 'list') {
    const { q, category, stock, state, sort, offset } = body;
    if ([q,category,stock,state,sort].some(v => v != null && (typeof v !== 'string' || v.length > 250)) ||
      (offset != null && (!Number.isSafeInteger(offset) || Number(offset) < 0))) return invalid();
    const capabilities={role,media,managed:true,quotations,content,sales,staff};
    if (role==='sales' || role==='content') {
      const products=role==='sales' && stock==='in' ? await call('sales_products',{needle:q || ''}) : [];
      return ok({...capabilities,products,categories:[],total:0,counts:{}});
    }
    return ok({ ...await call('catalogue_admin', { params: { q, category, stock, state, sort, offset } }), ...capabilities });
  }
  if (action === 'product' && typeof slug === 'string' && slugPattern.test(slug)) {
    const product = await call('catalogue_admin', { params: { slug } });
    return product ? ok({ product }) : invalid('Unknown product');
  }
  if (action === 'label' && ['category','brand'].includes(String(body.kind)) && typeof body.label === 'string' &&
    body.label.trim() && body.label.length <= 80 && typeof slug === 'string' && slug.length <= 80 &&
    (body.kind === 'brand' || slugPattern.test(slug))) {
    return ok({ saved: await call('catalogue_label', { kind: body.kind, label_text: body.label.trim(), category_slug: slug }) });
  }
  if (action === 'upload' && typeof body.image === 'string') {
    const key = env.SUPABASE_SERVICE_ROLE_KEY;
    if (!key || !env.SUPABASE_URL) throw Error();
    let bytes: Uint8Array;
    try { bytes = Uint8Array.from(atob(body.image), c => c.charCodeAt(0)); } catch { return invalid(); }
    const header = new TextDecoder().decode(bytes.slice(0,16));
    if (bytes.length < 24 || bytes.length > 750000 || !header.startsWith('RIFF') || !/^WEBPVP8[ LX]$/.test(header.slice(-8)) ||
      new DataView(bytes.buffer).getUint32(4,true) !== bytes.length - 8) return invalid('Choose a WebP photo below 750 KB');
    const path = 'admin/' + crypto.randomUUID() + '.webp';
    const result = await backend(env.SUPABASE_URL + '/storage/v1/object/product-images/' + path, {
      method: 'POST', body: new Blob([new Uint8Array(bytes)]), signal: AbortSignal.timeout(12000),
      headers: { apikey: key, Authorization: 'Bearer ' + key, 'Content-Type': 'image/webp', 'Cache-Control': 'max-age=31536000' }
    });
    if (!result.ok) throw Error();
    return ok({ path });
  }
  if ((action === 'write' || action === 'preview') && Array.isArray(items)) {
    const error = batchError(items);
    if (error) return invalid(error);
    if (action === 'preview') {
      const issues = await call('catalogue_check', { items });
      return ok({ issues });
    }
    const saved = await call('catalogue_save', { items, operator_email: actor, media_base: media });
    if (saved !== items.length) throw Error();
    return ok({ saved });
  }
  return invalid();
}
