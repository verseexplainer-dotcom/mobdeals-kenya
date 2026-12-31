import { salesTools } from './sales.js';
import { calculateQuote } from './quote-math.js';

const today = (days=0) => new Intl.DateTimeFormat('sv-SE',{timeZone:'Africa/Nairobi'}).format(Date.now()+days*86400000);
const terms = { payment:'Payment terms', deliveryTerms:'Delivery terms', warranty:'Warranty terms', notes:'Notes' };
const customerFields = { name:'Customer or company', type:'Customer type', contact:'Contact person', phone:'Phone', email:'Email', address:'Address', pin:'KRA PIN · optional' };
const money = value => 'KSh ' + (value || 0).toLocaleString('en-KE');
const amounts = q => [['Subtotal',q.subtotal],['Item discounts',-q.lineDiscounts],['Overall discount',-q.discount],
  ['VAT (' + q.vatBps/100 + '%)',q.tax],['Delivery',q.delivery],['Total',q.total]];

export function quotationTools({ $, api, fields, open, field, button, element, run, values, toast }) {
  const read = async params => (await api('quoteRead',params)).result;
  const action = (text, task) => button(text, () => run(task));
  const bar = (...buttons) => {
    const div = element('div'); div.className = 'bar wide'; div.append(...buttons); fields.append(div);
    return div;
  };
  const sales=salesTools({ $,api,fields,open,field,button,element,run,values,action,bar,edit,sheet });
  async function write(doc) {
    const { id } = await api('quoteWrite',{doc});
    await preview(id);
  }

  function contactInputs(customer,contact={}) {
    for (const [key,label] of Object.entries(customerFields)) {
      const type = key==='type' ? ['Individual','Company'] : key==='email' ? 'email' : 'text';
      contact[key] = field(key,label,customer?.[key] ?? (key==='type'?'Individual':''),type,['name','type'].includes(key));
      contact[key].maxLength = 300;
    }
  }

  function customerForm(row) {
    const id=row?.id ?? crypto.randomUUID();
    open(row ? 'Edit customer' : 'New customer','Save customer',async()=>{
      const customer=values();
      await api('customerSave',{id,customer,previous:row?.contact ?? null});
      toast('Customer saved');
      await list('customers');
    });
    fields.append(element('p','Only enter the details you need. Changes here leave saved quotations and orders unchanged.'));
    contactInputs(row?.contact);
  }

  async function settingsForm() {
    const {settings:d}=await api('settingsRead');
    open('Document settings','Save defaults',async()=>{
      const {days,vat,...terms}=values();
      if (!confirm('Apply these defaults to new quotations and manual orders?')) return;
      await api('settingsSave',{revision:d.revision,settings:{...terms,days:Number(days),vatBps:vat==='' ? null : Math.round(Number(vat)*100)}});
      toast('Defaults saved');
      await settingsForm();
    });
    fields.append(element('p','Leave VAT blank to require an explicit rate on each document. Existing documents keep their saved amounts and terms.'));
    const days=field('days','Quotation validity in days',d.days ?? 14,'number',true);
    days.min=1;days.max=365;
    const vat=field('vat','Default VAT %',d.vatBps==null ? '' : d.vatBps/100,'number');
    vat.step='0.01';vat.inputMode='decimal';vat.max=100;
    for (const [k,label] of Object.entries(terms)) field(k,label,d[k],'textarea').maxLength=k==='notes'?2000:1000;
  }
  $('settings').onclick=()=>run(settingsForm);

  async function list(kind='quotes',customerId) {
    const people = kind === 'customers';
    open(people ? 'Customers' : 'Quotations','',null);
    const controls=bar(action('+ New quotation',()=>edit()), action(people ? 'Quotations' : 'Customers',()=>list(people ? 'quotes' : 'customers')));
    if (people) controls.prepend(button('+ New customer',()=>customerForm()));
    const q = field('lookup',people ? 'Find customer' : 'Number or customer');
    const results = element('div'); results.className='wide records';
    let offset=0;
    const load = async (next=false) => {
      const rows = await read({kind,customerId,q:q.value.trim(),offset:next ? offset : 0});
      if (!next) { results.replaceChildren(); offset=0; }
      for (const r of rows) {
        const card = element('div');
        if (people) {
          card.append(element('strong',r.contact.name),element('p',[r.contact.type,r.contact.phone,r.contact.email].filter(Boolean).join(' · ')),
            button('Edit customer',()=>customerForm(r)),action('New quotation',()=>edit({customerId:r.id,customer:r.contact})),action('History',()=>list('quotes',r.id)));
          if (!$('orders').hidden) card.append(action('Enquiries',()=>sales.notes(r.id)),action('Orders',()=>sales.orders(r.id)));
        } else {
          card.append(action(r.number+' · '+r.name,()=>preview(r.id)),element('p',r.status+' · '+money(r.total)));
        }
        results.append(card);
      }
      offset += rows.length;
      if (!offset) results.append(element('p',people ? 'No matching customers' : 'No matching quotations'));
      more.hidden = rows.length < 20;
    };
    const more = action('Show more',()=>load(true));
    fields.append(action('Search',()=>load()),results,more);
    await load();
  }

  async function edit(source={},manual=false) {
    if (!source.items) {
      const {settings}=await api('settingsRead');
      source={...settings,revision:0,validUntil:today(settings.days ?? 14),...source};
    }
    const id = source.id || crypto.randomUUID();
    let customerId = source.customerId;
    const lines = new Map();
    const collect = () => {
      const v = values();
      const customer = Object.fromEntries(Object.keys(customerFields).map(k=>[k,v[k]]));
      return { id,revision:source.revision || 0,status:'draft',customer,customerId,issued:v.issued ?? today(),validUntil:v.validUntil ?? today(),
        ...Object.fromEntries(Object.keys(terms).map(k=>[k,v[k]])),discount:Number(v.discount),delivery:Number(v.delivery),
        vatBps:Math.round(Number(v.vat)*100),items:[...lines.values()].map(({slug,name,qty,price,discount})=>({
          slug,name:name.value.trim(),quantity:qty.valueAsNumber,unitPrice:price.valueAsNumber,discount:discount.valueAsNumber
        })) };
    };
    open(manual ? 'Manual order' : source.number || 'New quotation',manual ? 'Create order' : 'Save draft',async()=>{
      const doc = collect();
      calculateQuote(doc);
      if (doc.validUntil<doc.issued) throw Error('Validity must extend through the issue date.');
      if (manual) await sales.create(id,{manual:doc}); else await write(doc);
    });
    const contact = {};
    const customerSearch = field('find','Find an existing customer');
    const matches = element('div'); matches.className = 'wide records';
    fields.append(action('Find customer',async()=>{
      const people = await read({kind:'customers',q:customerSearch.value});
      matches.replaceChildren(...people.map(r=>button([r.contact.name,r.contact.phone].filter(Boolean).join(' · '),()=>{
        customerId=r.id;
        for (const k in contact) contact[k].value=r.contact[k] || '';
        matches.replaceChildren();
      })));
      if (!people.length) matches.textContent='No match. Enter new customer details below.';
    }),matches);
    contactInputs(source.customer,contact);
    if (!manual) field('issued','Issue date',source.issued ?? today(),'date',true);
    if (!manual) field('validUntil','Valid until',source.validUntil ?? today(14),'date',true);
    fields.append(element('h3','Items'));
    const lookup = field('productSearch','Search the catalogue');
    const products = element('div'); products.className = 'wide records';
    fields.append(action('Find product',async()=>{
      const {products:rows} = await api('list',{q:lookup.value,stock:'in'});
      products.replaceChildren(...rows.filter(p=>p.visible).map(p=>button(p.name+' · '+money(p.priceKes),()=>{
        add({slug:p.slug,name:p.name,unitPrice:p.priceKes}); products.replaceChildren(); lookup.value='';
      })));
      if (!products.childElementCount) products.textContent='No available match. Refine search or add a custom item.';
    }),products);
    const holder=element('div'); holder.className='wide';
    const total=element('p');
    const recalc = () => {
      try {total.textContent=amounts(calculateQuote(collect())).map(([k,v])=>k+'  '+money(v)).join('\n');}
      catch (e) {total.textContent=e.message;}
    };
    function add(p={}) {
      if (lines.size>=50) { $('error').textContent='Limit of 50 items'; return; }
      const group=element('fieldset'); group.className='quote-line';
      const name=field('item','Item or service',p.name,'text',true);
      const qty=field('units','Quantity',p.quantity ?? 1,'number',true);
      const price=field('unit','Unit price · KSh',p.unitPrice,'number',true);
      const discount=field('less','Line discount · KSh',p.discount ?? 0,'number',true);
      qty.min=price.min=1;
      group.append(name.parentNode,qty.parentNode,price.parentNode,discount.parentNode,
        button('Remove',()=>{lines.delete(group);group.remove();recalc();}));
      lines.set(group,{slug:p.slug || '',name,qty,price,discount});
      holder.append(group); recalc();
    }
    fields.append(holder,button('+ Custom item',()=>add()));
    fields.append(element('h3','Totals in Kenyan shillings'));
    field('discount','Overall discount',source.discount ?? 0,'number',true);
    field('delivery','Delivery charge',source.delivery ?? 0,'number',true);
    const vat = field('vat','VAT % · enter 0 if excluded',source.vatBps == null ? '' : source.vatBps/100,'number',true);
    vat.step='0.01'; vat.max=100; vat.inputMode='decimal';
    fields.append(element('p','VAT applies to discounted goods before delivery. Rounded once to whole KSh.'),total);
    for (const [k,label] of Object.entries(terms)) field(k,label,source[k],'textarea');
    if (manual) sales.fulfilment();
    fields.oninput = recalc;
    for (const item of source.items ?? []) add(item);
    recalc();
  }

  function sheet(q,order) {
    const page = element('article'); page.className='wide quote-sheet';
    const logo = new Image(); logo.src='/mobdeals.webp';logo.width=150;logo.alt='MobDeals Kenya';
    const b=q.business, c=q.customer;
    page.append(logo,element('p',[b.address,b.phone,b.email].join(' · ')),element('h2',(order ? 'Order ' : 'Quotation ')+q.number),
      element('strong',q.status.toUpperCase()+' · '+q.issued+(order ? '' : ' to '+q.validUntil)),element('h3',c.name),
      element('p',[c.contact,c.phone,c.email,c.address,c.pin && 'KRA PIN '+c.pin].filter(Boolean).join(' · ')));
    const table = element('table');
    const head = table.createTHead().insertRow();
    for (const k of ['Item','Qty','Unit','Discount','Amount']) head.append(element('th',k));
    const rows=table.createTBody();
    for (const l of q.items) {
      const row=rows.insertRow();
      for (const value of [l.name,l.quantity,l.unitPrice,l.discount,l.subtotal]) row.insertCell().textContent=(value || 0).toLocaleString('en-KE');
    }
    page.append(table);
    for (const [label,value] of amounts(q)) {
      const line=element('div',label); line.append(element('strong',money(value)));page.append(line);
    }
    for (const [k,label] of Object.entries(terms)) if(q[k]) page.append(element('h3',label),element('p',q[k]));
    if (order) page.append(element('h3',order.method==='pickup' ? 'Collection' : 'Delivery'),
      element('p',order.address),element('p',order.payment+' · '+money(order.paid)+' received · '+money(order.total-order.paid)+' outstanding'));
    page.append(element('p',b.siteUrl));
    fields.append(page);
    const controls = bar(button('Print / Save PDF',()=>{
      const copy=page.cloneNode(true);
      const title=document.title;
      document.title=q.number; document.body.append(copy);
      window.addEventListener('afterprint',()=>{copy.remove();document.title=title;},{once:true});
      window.print();
    }));
    return controls;
  }

  async function preview(id) {
    const q = await read({id});
    if (!q) throw Error('Quotation unavailable');
    open(q.number,'',null);
    const controls=sheet(q);
    const b=q.business, c=q.customer;
    controls.append(action('Duplicate',()=>edit({...q,id:null,number:null,revision:0,issued:today(),validUntil:today(14)})));
    if (!$('orders').hidden && q.status==='accepted') controls.append(button('Convert to order',()=>sales.convert(q)));
    if (q.status==='draft') controls.append(action('Edit draft',()=>edit(q)));
    if (['draft','sent'].includes(q.status) && q.validUntil>=today()) {
      const message = [b.name+' · '+q.number,'Valid through '+q.validUntil,...q.items.map(l=>l.quantity+' × '+l.name+' · '+money(l.subtotal)),
        ...amounts(q).map(([label,value])=>label+' '+money(value)),q.payment,q.deliveryTerms,q.warranty,b.phone].filter(Boolean).join('\n');
      const share = (label,href) => {
        const a=element('a',label); a.href=href;a.target='_blank';a.rel='noreferrer';controls.append(a);
      };
      share('WhatsApp','https://wa.me/?text='+encodeURIComponent(message));
      if (c.email) share('Email','mailto:'+encodeURIComponent(c.email)+'?subject='+encodeURIComponent(q.number)+'&body='+encodeURIComponent(message));
      const transitions=q.status==='draft' ? ['sent'] : ['accepted','rejected'];
      for (const status of transitions) controls.append(action('Mark '+status,async()=>{
        if (confirm('Mark '+q.number+' '+status+'? Issued quotations cannot be edited.')) await write({ id:q.id,revision:q.revision,status });
      }));
      fields.append(element('p','Sharing opens a message. Attach the saved PDF if needed. Mark sent after sending it.'));
    }
    fields.append(element('h3','History'),element('p',q.history.map(h=>new Date(h.changed_at).toLocaleString('en-KE')+' · '+h.status+' · '+h.actor).join('\n')),
      action('All quotations',()=>list()));
  }
  $('quotes').onclick=()=>run(()=>list());
  $('customers').onclick=()=>run(()=>list('customers'));
}
