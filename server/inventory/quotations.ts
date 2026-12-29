import { calculateQuote } from '../../admin/public/quote-math.js';
import { getPolicyIndex } from '../chat/catalog.ts';

const uuid = /^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/i;
const text = (v:unknown, size=300) => {
  if (typeof v !== 'string' || v.length > size) throw Error();
  return v.trim();
};
function date(v:unknown) {
  const value = text(v,10);
  if (!/^\d{4}-\d\d-\d\d$/.test(value) || new Date(value).toISOString().slice(0,10) !== value) throw Error();
  return value;
}
export function customerDetails(contact: Record<string,unknown>) {
  const customer = Object.fromEntries(['name','type','contact','phone','email','address','pin'].map(k=>[k,text(contact[k] ?? '')]));
  if (!customer.name || !['Individual','Company'].includes(customer.type) ||
      (customer.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(customer.email))) throw Error();
  return customer;
}
export function documentDefaults(input: Record<string,unknown>) {
  const {days,vatBps}=input;
  if (typeof days!=='number' || !Number.isInteger(days) || days<1 || days>365 ||
      (vatBps!==null && (typeof vatBps!=='number' || !Number.isInteger(vatBps) || vatBps<0 || vatBps>10000))) throw Error();
  return {days,vatBps,payment:text(input.payment,1000),deliveryTerms:text(input.deliveryTerms,1000),
    warranty:text(input.warranty,1000),notes:text(input.notes,2000)};
}
export function quotePayload(doc: Record<string,unknown>) {
  const { id,status,revision,customerId } = doc;
  if (typeof id !== 'string' || !uuid.test(id) || typeof revision !== 'number' || !Number.isInteger(revision) || revision<0) throw Error();
  if (status !== 'draft') {
    if (!['sent','accepted','rejected','expired'].includes(text(status))) throw Error();
    return { id,status,revision };
  }
  if (customerId && !uuid.test(text(customerId))) throw Error();
  const issued = date(doc.issued), validUntil = date(doc.validUntil);
  if (issued>validUntil) throw Error();
  const contact = doc.customer as Record<string,unknown>;
  const customer = customerDetails(contact);
  const totals = calculateQuote(doc);
  const lines = doc.items as Record<string,unknown>[];
  const items = lines.map((line,i) => {
    const name = text(line.name,500), slug = text(line.slug ?? '');
    if (!name || (slug && !/^[a-z0-9]+(-[a-z0-9]+)*$/.test(slug))) throw Error();
    return { ...totals.items[i], name,slug };
  });
  const { name,phone,email,address,siteUrl } = getPolicyIndex().store;
  return { id,revision,status,customer,customerId:customerId || null,issued,validUntil,
    business:{name,phone,email,address,siteUrl},payment:text(doc.payment,1000),deliveryTerms:text(doc.deliveryTerms,1000),
    warranty:text(doc.warranty,1000),notes:text(doc.notes,2000),...totals,items };
}
