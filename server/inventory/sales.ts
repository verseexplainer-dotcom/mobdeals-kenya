import { quotePayload } from './quotations.ts';

function id(value:unknown) {
  if (typeof value!=='string' || !/^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/i.test(value)) throw Error();
  return value;
}
function revision(v:unknown) {
  if (typeof v!=='number' || !Number.isInteger(v) || v<1) throw Error();
  return v;
}
function text(v:unknown,required=false) {
  if (typeof v!=='string' || v.length>1000 || (required && !v.trim())) throw Error();
  return v.trim();
}
export function salesInput(action:unknown,d:Record<string,unknown>) {
  if (action==='report') {
    if (typeof d.month!=='string' || !/^20\d\d-(0[1-9]|1[012])$/.test(d.month)) throw Error();
    return { name:'operations_report', args:{ month_start:d.month+'-01' } };
  }
  if (action==='salesRead') {
    const {offset=0}=d;
    if (typeof offset!=='number' || !Number.isSafeInteger(offset) || offset<0) throw Error();
    return { name:'sales_read',args:{params:{kind:d.kind==='notes' ? 'notes' : 'orders',offset,q:text(d.q ?? ''),
      id:d.id ? id(d.id) : undefined,customerId:d.customerId ? id(d.customerId) : undefined}} };
  }
  const key=id(d.id);
  if (action==='orderCreate') {
    const method=text(d.method);
    if (method!=='delivery' && method!=='pickup') throw Error();
    const common={id:key,method,address:method==='delivery' ? text(d.address,true) : '',notes:text(d.notes)};
    if (d.quoteId) return {name:'order_create',args:{doc:{...common,quoteId:id(d.quoteId),quoteRevision:revision(d.quoteRevision)}}};
    const manual=quotePayload({...(d.manual as object),status:'draft',id:key,revision:0});
    if (!('total' in manual) || manual.total<=0) throw Error();
    return {name:'order_create',args:{doc:{...common,manual}}};
  }
  const event=text(d.event ?? '');
  if (action==='interaction') {
    if (event==='complete') return {name:'customer_interaction',args:{doc:{id:key,event}}};
    const source=text(d.source,true);
    if (!['Website','WhatsApp','Phone','Referral','In store','Other'].includes(source)) throw Error();
    const followUp=d.followUp ? text(d.followUp) : null;
    if (followUp && (!/^\d{4}-\d\d-\d\d$/.test(followUp) || new Date(followUp).toISOString().slice(0,10)!==followUp)) throw Error();
    return {name:'customer_interaction',args:{doc:{id:key,customerId:id(d.customerId),source,notes:text(d.notes,true),followUp}}};
  }
  if (action!=='orderEvent' || !['receipt','refund','confirmed','processing','ready','dispatched','delivered','cancelled'].includes(event)) throw Error();
  const amount=['receipt','refund'].includes(event) ? d.amount : 0;
  if (typeof amount!=='number' || !Number.isSafeInteger(amount) || amount<0 || amount>2147483647 ||
      (['receipt','refund'].includes(event) && !amount)) throw Error();
  return {name:'order_event',args:{doc:{id:key,event,amount,reason:text(d.reason,true),revision:revision(d.revision)}}};
}
