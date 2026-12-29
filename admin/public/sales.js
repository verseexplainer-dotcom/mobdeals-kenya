const money = value => 'KSh ' + (value || 0).toLocaleString('en-KE');
const ratio = (n,d) => d ? (100*(n || 0)/d).toFixed(1)+'%' : '—';
const localDay = () => new Intl.DateTimeFormat('sv-SE',{timeZone:'Africa/Nairobi'}).format(new Date());
const date = value => new Date(value).toLocaleString('en-KE',{timeZone:'Africa/Nairobi'});

export function salesTools({ $,api,fields,open,field,button,element,run,values,action,bar,edit,sheet }) {
  const call = async (op,doc) => (await api(op,{doc})).result;
  const read = doc => call('salesRead',doc);
  function fulfilment() {
    fields.append(element('h3','Fulfilment'));
    const method=field('method','Method','pickup',['pickup','delivery']);
    const address=field('destination','Delivery address','','textarea');
    method.onchange=()=>{address.parentNode.hidden=method.value==='pickup';address.required=!address.parentNode.hidden;};
    method.onchange();
    field('internal','Internal order notes','','textarea');
  }
  async function create(id,source) {
    const v=values();
    if (!confirm('Create this internal order? This does not reserve stock or take payment.')) return;
    const saved=await call('orderCreate',{id,method:v.method,address:v.destination,notes:v.internal,...source});
    await order(saved);
  }
  function convert(q) {
    const id=crypto.randomUUID();
    open('Convert '+q.number,'Create order',()=>create(id,{quoteId:q.id,quoteRevision:q.revision}));
    fields.append(element('p',q.customer.name+' · '+money(q.total)+' · '+q.items.length+' lines'));
    fulfilment();
  }
  async function orders(customerId,q='',offset=0) {
    const rows=await read({customerId,q,offset});
    open('Orders','',null);
    bar(action('+ Manual order',()=>edit({},true)),action('Follow-ups',()=>notes()));
    const query=field('lookup','Find by reference or customer',q);
    fields.append(action('Search',()=>orders(customerId,query.value)));
    for (const r of rows) {
      const card=element('div');card.className='wide records';
      card.append(action(r.reference+' · '+r.name,()=>order(r.id)),element('p',[r.state,r.payment,money(r.paid)+' of '+money(r.total)].join(' · ')));
      fields.append(card);
    }
    if (!rows.length) fields.append(element('p','No matching orders.'));
    if (offset) fields.append(action('Previous',()=>orders(customerId,q,offset-20)));
    if (rows.length===20) fields.append(action('Next',()=>orders(customerId,q,offset+20)));
  }
  async function order(id) {
    const o=await read({id});
    if (!o) throw Error('Order unavailable');
    open(o.reference,'',null);
    const controls=sheet({...o.document,number:o.reference,items:o.items,status:o.state,issued:date(o.created_at)},o);
    const next={pending:'confirmed',confirmed:'processing',processing:o.method==='pickup'?'ready':'dispatched',ready:'delivered',dispatched:'delivered'}[o.state];
    function change(event) {
      const payment=['receipt','refund'].includes(event);
      const label={receipt:'Record payment',refund:'Record refund',ready:'Ready for collection',cancelled:'Cancel order'}[event] || 'Mark '+event;
      controls.append(button(label,()=>{
        open(label,'Confirm',async()=>{
          const v=values();
          if (!confirm(label+' for '+o.reference+'?')) return;
          await call('orderEvent',{id,revision:o.revision,event,amount:Number(v.amount),reason:v.reason});
          await order(id);
        });
        fields.append(element('p',o.reference+' · '+o.document.customer.name+' · '+money(o.paid)+' paid of '+money(o.total)));
        if (payment) {
          const limit=event==='refund'?o.paid:o.total-o.paid;
          const amount=field('amount','Amount · KSh',limit,'number',true); amount.min=1;amount.max=limit;
          fields.append(element('p','Record a completed offline transaction. No money is transferred here.'));
        }
        field('reason','Reason or internal reference','','text',true);
      }));
    }
    if (next) change(next);
    if (!['cancelled','pending'].includes(o.state) && o.paid<o.total) change('receipt');
    if (o.paid>0) change('refund');
    if (next && !o.paid) change('cancelled');
    fields.append(element('h3','Internal records'),element('p',o.notes),
      element('p',o.history.map(h=>[date(h.at_time),h.event,h.amount && money(h.amount),h.reason,h.actor].filter(Boolean).join(' · ')).join('\n')),
      action('All orders',()=>orders()));
  }
  async function notes(customerId,offset=0) {
    const rows=await read({kind:'notes',customerId,offset});
    open(customerId ? 'Customer interactions' : 'Open follow-ups','',null);
    if (customerId) bar(button('+ Log enquiry',()=>{
      const id=crypto.randomUUID();
      open('Log enquiry','Save interaction',async()=>{
        const {source,notes:body,followUp}=values();
        await call('interaction',{id,customerId,source,notes:body,followUp});
        await notes(customerId);
      });
      field('source','Source','WhatsApp',['Website','WhatsApp','Phone','Referral','In store','Other']);
      field('notes','Notes','','textarea',true);
      field('followUp','Follow up on','','date');
    }),action('Orders',()=>orders(customerId)));
    if (!rows.length) fields.append(element('p','No interactions to show.'));
    for (const r of rows) {
      const card=element('div');card.className='wide records';
      card.append(element('strong',r.name+' · '+r.source),element('p',r.notes),
        element('p',date(r.created_at)+(r.follow_up ? ' · '+(r.completed_at?'Completed':r.follow_up<=localDay()?'Due':'Follow up')+' '+r.follow_up : '')));
      if (!customerId) card.append(action('History',()=>notes(r.customer_id)));
      if (r.follow_up && !r.completed_at) card.append(action('Complete',async()=>{
        await call('interaction',{event:'complete',id:r.id});await notes(customerId);
      }));
      fields.append(card);
    }
    if (offset) fields.append(action('Previous',()=>notes(customerId,offset-20)));
    if (rows.length===20) fields.append(action('Next',()=>notes(customerId,offset+20)));
  }
  async function reports(month=localDay().slice(0,7)) {
    const {stock,quotes,orders,cash,margin,top}=await call('report',{month});
    open('Business overview','',null);
    const picker=field('period','Month · Nairobi time',month,'month',true);
    fields.append(action('View month',()=>reports(picker.value)));
    const group=(title,entries)=>{
      fields.append(element('h3',title));
      for (const [key,value] of entries) {
        const line=element('div',key);line.className='metric';line.append(element('strong',value));fields.append(line);
      }
    };
    group('Current stock', [['Published',stock.published],['Low stock',stock.low],['Out of stock',stock.out],['Units counted',stock.units ?? '—'],
      ['Known inventory cost',stock.value==null ? '—' : money(stock.value)],['Missing count or cost',stock.unvalued]]);
    group('Quotations created this month',[['Created',quotes.created],['Quoted',money(quotes.value)],['Accepted incl. converted',quotes.accepted],
      ['Accepted value',money(quotes.acceptedValue)],['Converted to orders',quotes.converted],['Conversion',ratio(quotes.converted,quotes.created)]]);
    group('Orders confirmed this month',[['Confirmed, excluding cancelled',orders.confirmed],['Order value',money(orders.value)],
      ['Estimated gross profit',margin.profit==null?'—':money(margin.profit)],['Estimated margin',ratio(margin.profit,margin.pricedGoods)],['Excluded for missing cost',margin.excluded]]);
    fields.append(element('p','Profit uses discounted goods and unit costs at order creation. It excludes tax, delivery and orders missing any unit cost.'));
    group('Manual payment entries this month',[['Received',money(cash.received)],['Refunded',money(cash.refunded)],['Net receipts',money(cash.net)]]);
    if (top.length) group('Top items by confirmed units',top.map(r=>[r.name,r.units]));
    const exportSummary=button('Download report',()=>{
      const data=JSON.stringify({month,stock,quotes,orders,cash,margin,top},null,2);
      const url=URL.createObjectURL(new Blob([data],{type:'application/json'}));
      const link=element('a');link.href=url;link.download='mobdeals-'+month+'.json';link.click();
      setTimeout(()=>URL.revokeObjectURL(url),1000);
    });
    fields.append(exportSummary);
  }
  $('orders').onclick=()=>run(()=>orders());
  $('followups').onclick=()=>run(()=>notes());
  $('reports').onclick=()=>run(()=>reports());
  return {fulfilment,create,convert,notes,orders};
}
