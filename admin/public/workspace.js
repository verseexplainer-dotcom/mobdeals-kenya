import { staffTools } from './staff.js';
import { contentTools } from './content.js';
import { quotationTools } from './quotes.js';
import { batchError, columns, csvProducts, readCSV } from './products.js';

const money = n => 'KSh ' + n.toLocaleString('en-KE');
const element = (tag, text = '') => Object.assign(document.createElement(tag), { textContent: text });
const button = (text, onclick) => Object.assign(element('button', text), { type: 'button', onclick });
const date = value => new Date(value).toLocaleString('en-KE');
const statuses = ['draft','published','scheduled','archived'];
const numberFields = ['priceKes','compareAtKes','cost','quantity','threshold'];
const localTime = value => value ? new Date(Date.parse(value) - new Date(value).getTimezoneOffset()*60000).toISOString().slice(0,16) : '';

async function compress(file) {
  if (!/^image\/(jpeg|png|webp)$/.test(file.type) || file.size > 12000000) throw Error('Choose a JPEG, PNG or WebP under 12 MB.');
  const image = await createImageBitmap(file);
  const scale = Math.min(1, 1440 / Math.max(image.width, image.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1,Math.round(image.width * scale));
  canvas.height = Math.max(1,Math.round(image.height * scale));
  canvas.getContext('2d').drawImage(image,0,0,canvas.width,canvas.height);
  image.close();
  for (const quality of [0.84,0.7,0.55]) {
    const uri = canvas.toDataURL('image/webp',quality);
    if (uri.startsWith('data:image/webp;') && uri.length < 1000000) return uri.split(',')[1];
  }
  throw Error('Photo too large. Choose a smaller image.');
}

export function catalogueTools({ $, api, toast, refresh }) {
  const dialog = $('workspace'), fields = $('fields'), form = $('work'), commit = $('commit');
  const selected = new Map();
  let data, submit, busy = false, dirty = false;
  const selection = () => {
    $('bulk').disabled = !selected.size;
    $('bulk').textContent = 'Bulk edit' + (selected.size ? ' (' + selected.size + ')' : '');
  };
  function close() {
    if (!busy && (!dirty || confirm('Discard unsaved changes?'))) dialog.close();
  }
  dialog.oncancel = e => { e.preventDefault(); close(); };
  $('close').onclick = close;
  form.oninput = () => { dirty = true; };
  window.addEventListener('beforeunload', e => { if (dialog.open && (dirty || busy)) e.preventDefault(); });

  async function run(task) {
    if (busy) return;
    busy = form.inert = true;
    $('error').textContent = '';
    try { await task(); }
    catch (error) {
      if (!dialog.open) open('Unable to open this view','',null);
      $('error').textContent = error.status === 409 ? 'Conflict. Check for duplicate SKUs or slugs, changed records and quotation dates, then refresh.' :
        error.status === 401 ? 'Session expired. Close and refresh to sign in again.' : error.message || 'Check your connection and try again.';
    } finally { busy = form.inert = false; }
  }
  function open(title, action, handler) {
    $('workspace-title').textContent = title;
    $('error').textContent = '';
    fields.oninput = null;
    fields.replaceChildren();
    dirty = false;
    submit = handler;
    commit.textContent = action;
    commit.hidden = !action;
    commit.disabled = false;
    if (!dialog.open) dialog.showModal();
    dialog.scrollTop = 0;
  }
  form.onsubmit = e => { e.preventDefault(); if (!commit.hidden && !commit.disabled) void run(submit); };
  function field(key, text, value = '', type = 'text', required = false) {
    const label = element('label', text);
    const input = element(Array.isArray(type) ? 'select' : type === 'textarea' ? 'textarea' : 'input');
    if (Array.isArray(type)) {
      for (const item of type) input.add(new Option(item || 'No change',item));
    } else if (type === 'textarea') { label.className = 'wide'; input.rows = 3; }
    else input.type = type;
    input.name = key;
    input.required = required;
    if (type !== 'file') input.value = value ?? '';
    if (type === 'number') { input.min = key === 'priceKes' ? 1 : 0; input.step = 1; input.inputMode = 'numeric'; }
    label.append(input);
    fields.append(label);
    return input;
  }
  function values() {
    const result = {};
    for (const [key, val] of new FormData(form)) {
      if (typeof val !== 'string') continue;
      result[key] = numberFields.includes(key) ? (val ? Number(val) : null) : val.trim();
    }
    return result;
  }
  async function done(message) {
    selected.clear(); selection(); dialog.close(); await refresh(); toast(message);
  }
  async function save(items, originals = []) {
    const error = batchError(items);
    if (error) throw Error(error);
    const large = originals.filter((p,i) => Math.abs(items[i].priceKes/p.priceKes-1)>=0.3);
    if (large.length && !confirm('Price changes of 30% or more on ' + large.length + ' product(s). Continue?')) return;
    if ((items.length > 1 || items.some((p,i) => p.state !== originals[i]?.state && p.state !== 'draft')) &&
        !confirm('Save ' + items.length + ' product(s) with these changes?')) return;
    const { saved } = await api('write',{ items });
    await done('Saved ' + saved + (saved === 1 ? ' product' : ' products'));
  }
  function editor(p) {
    const images = [...p.images];
    open(p.revision < 0 ? 'New product' : 'Edit product','Save product',async () => {
      const v = values();
      const item = { ...v, revision: p.revision, images, inStock: v.inStock === 'In stock', featured: v.featured === 'Yes',
        publishAt: v.publishAt ? new Date(v.publishAt).toISOString() : null, seoTitle: v.seoTitle || v.name };
      await save([item],p.revision < 0 ? [] : [p]);
    });
    field('name','Product name',p.name,'text',true);
    field('id','SKU',p.id,'text',true);
    const slug = field('slug','URL slug',p.slug,'text',true);
    slug.readOnly = p.revision >= 0;
    slug.pattern = '[a-z0-9]+(-[a-z0-9]+)*';
    const brand = field('brand','Brand',p.brand,'text',true);
    const options = element('datalist');
    options.id = 'brands';
    for (const name of data.brands ?? []) options.append(new Option(name,name));
    brand.setAttribute('list',options.id); brand.after(options);
    field('category','Category',p.category ?? data.categories[0],data.categories,true);
    field('condition','Condition',p.condition ?? 'New',['New','Refurbished','Open box','Pre-owned'],true);
    field('state','Publication',p.state,statuses,true);
    field('publishAt','Schedule · local time',localTime(p.publishAt),'datetime-local');
    field('featured','Featured product',p.featured ? 'Yes' : 'No',['No','Yes']);
    field('warranty','Warranty',p.warranty);
    fields.append(element('h3','Pricing and stock'));
    field('priceKes','Selling price · KSh',p.priceKes,'number',true);
    field('compareAtKes','Regular price before discount',p.compareAtKes > p.priceKes ? p.compareAtKes : null,'number');
    field('cost','Private unit cost · KSh',p.cost,'number');
    field('supplier','Private supplier',p.supplier);
    const qty = field('quantity','Units on hand',p.quantity,'number',p.quantity != null);
    qty.placeholder = 'Leave blank if unknown';
    field('threshold','Low stock at',p.threshold,'number');
    const status = field('inStock','Availability if uncounted',p.inStock ? 'In stock' : 'Out of stock',['In stock','Out of stock']);
    qty.oninput = () => { status.disabled = qty.value !== ''; };
    qty.oninput();
    field('reason','Reason for this edit',p.revision < 0 ? 'New product' : '','text',true);
    fields.append(element('h3','Product photos'),element('p','The first photo is primary. Photos upload to public storage immediately, even on a draft.'));
    const gallery = element('div'); gallery.className = 'gallery'; fields.append(gallery);
    const render = () => {
      gallery.replaceChildren();
      images.forEach((key,i) => {
        const row = element('div'), img = new Image();
        img.src = data.media + key; img.alt = 'Photo ' + (i+1);
        row.append(img);
        const move = target => { images.splice(i,1); if (target >= 0) images.splice(target,0,key); dirty = true; render(); };
        if (i) row.append(button('First',() => move(0)),button('Earlier',() => move(i-1)));
        else row.append(element('strong','Primary'));
        row.append(button('Remove',() => move(-1)));
        gallery.append(row);
      });
    };
    render();
    const upload = field('photos','Add photos · up to 12','','file');
    upload.accept = 'image/png,image/jpeg,image/webp'; upload.multiple = true;
    upload.onchange = () => run(async () => {
      for (const file of upload.files) {
        if (images.length >= 12) throw Error('Limit of 12 photos');
        commit.textContent = 'Uploading…';
        try { images.push((await api('upload',{ image: await compress(file) })).path); render(); }
        finally { commit.textContent = 'Save product'; }
      }
      upload.value = '';
    });
    field('specs','Technical specifications',p.specs,'textarea');
    field('description','Description',p.description,'textarea');
    field('seoTitle','SEO title',p.seoTitle);
    field('seoDescription','SEO description',p.seoDescription);
    if (p.history?.length) {
      const details = element('details');
      details.append(element('summary','Price and movement history · latest 50'));
      for (const h of p.history) details.append(element('p',[date(h.edited_at),money(h.price_kes),h.in_stock ? 'In stock' : 'Out of stock',
        (h.previous_quantity ?? '?') + ' → ' + (h.quantity ?? '?') + (h.delta == null ? '' : ' (' + (h.delta > 0 ? '+' : '') + h.delta + ')'),
        h.reason,h.actor].filter(Boolean).join(' · ')));
      fields.append(details);
    }
  }
  $('create').onclick = () => editor({ revision:-1, state:'draft', images:[] });
  $('labels').onclick = () => {
    open('Categories & brands','Add',async () => { await api('label',{slug:'',...values()}); await done('Added'); });
    const kind = field('kind','Add','category',['category','brand']);
    field('label','Display name','','text',true);
    const slug = field('slug','Category slug','','text',true);
    kind.onchange = () => { slug.disabled = kind.value !== 'category'; slug.required = !slug.disabled; };
    fields.append(element('p','Categories · ' + data.categories.join(', ')),element('p','Brands · ' + (data.brands ?? []).join(', ')));
  };
  $('bulk').onclick = () => {
    open('Edit ' + selected.size + ' products','Review and save',async () => {
      const v = values();
      const patch = Object.fromEntries(Object.entries(v).filter(([,value]) => value !== '' && value != null));
      if (Object.keys(patch).length <= 1) throw Error('Choose a field to update');
      const originals = [];
      for (const p of selected.values()) {
        const { product } = await api('product',{ slug:p.slug });
        if (product.revision !== p.revision) throw Error('Product changed. Refresh and reselect.');
        delete product.history;
        originals.push(product);
      }
      await save(originals.map(p => ({...p,...patch})),originals);
    });
    fields.append(element('p',[...selected.values()].map(p => p.name).join('\n')));
    field('priceKes','Set selling price · KSh','','number');
    field('quantity','Set units on hand','','number');
    field('category','Category','',['',...data.categories]);
    field('state','Publication','',['','draft','published','archived']);
    field('reason','Reason','','text',true);
  };
  $('import').onclick = () => {
    let rows, items;
    open('Import CSV','Preview',async () => {
      if (items) return save(items);
      const mapped = csvProducts(rows.slice(1),values());
      const error = batchError(mapped);
      if (error) throw Error(error);
      const { issues } = await api('preview',{ items:mapped });
      if (issues.length) throw Error(issues.map(x => 'Row ' + x.row + ' · ' + x.message).join('\n'));
      items = mapped;
      fields.replaceChildren(element('p','New drafts · add photos before publishing.'));
      for (const p of items) fields.append(element('p',[p.id,p.name,p.category,money(p.priceKes),'Stock ' + (p.quantity ?? 'unknown')].join(' · ')));
      commit.textContent = 'Import ' + items.length + ' drafts';
    });
    commit.disabled = true;
    const link = element('a','Download CSV template');
    link.href = '/products.csv'; link.download = 'products.csv';
    fields.append(link,element('p','Import 1–50 new products. Match your columns below. Existing SKUs are protected.'));
    const file = field('file','CSV file','','file',true);
    file.accept = '.csv,text/csv';
    file.onchange = () => run(async () => {
      commit.disabled = true;
      while (fields.children.length > 3) fields.lastChild.remove();
      if (!file.files[0] || file.files[0].size > 300000) throw Error('Choose a CSV under 300 KB.');
      rows = readCSV(await file.files[0].text());
      for (const key of columns) {
        const match = rows[0].findIndex(h => h.toLowerCase()===key.toLowerCase());
        const select = field(key,key,'',[]);
        select.add(new Option('Skip',''));
        rows[0].forEach((h,i) => select.add(new Option(h,String(i))));
        if (match >= 0) select.value = String(match);
      }
      commit.disabled = false;
    });
  };
  staffTools({ $,api,fields,open,field,element,button,run,values });
  contentTools({ $,api,open,field,fields,values,element,button,run,compress,media:()=>data.media });
  quotationTools({ $,api,fields,open,field,button,element,run,values,toast });
  return {
    setData(next) {
      data = next;
      const inventory=next.role==='owner' || next.role==='inventory';
      for (const id of ['create','import','labels','bulk','inventory-controls']) $(id).hidden=!inventory;
      $('low').parentNode.hidden=!inventory;
      $('dashboard').querySelector('h1').textContent=inventory ? 'Inventory' : next.role==='sales' ? 'Sales' : 'Content';
      $('staff').hidden=!next.staff;
      $('settings').hidden=!next.quotations || next.role!=='owner';
      $('orders').hidden = $('followups').hidden = !next.sales;
      $('reports').hidden=!next.sales || next.role!=='owner';
      $('content').hidden = !next.content;
      $('quotes').hidden = $('customers').hidden = !next.quotations;
    },
    decorate(form,p) {
      form.classList.add('managed');
      const identity = form.querySelector('.identity');
      if (!p.visible) identity.querySelector('a').removeAttribute('href');
      identity.querySelector('small').textContent += ' · ' + p.state + (p.quantity == null ? '' : ' · ' + p.quantity + ' units');
      const choose = element('div'); choose.className = 'chooser';
      const label = element('label','Select');
      const check = Object.assign(element('input'),{ type:'checkbox', checked:selected.has(p.slug) });
      check.onchange = () => {
        if (check.checked && selected.size >= 50) { check.checked = false; toast('Select up to 50'); return; }
        if (check.checked) selected.set(p.slug,p); else selected.delete(p.slug);
        selection();
      };
      label.prepend(check); choose.append(label); identity.append(choose);
      const edit = button('Edit',() => {
        open('Loading product…','',null);
        void run(async () => editor((await api('product',{slug:p.slug})).product));
      });
      edit.className = 'primary';
      choose.append(edit);
    },
    render(products,stock,row) {
      if ($('inventory-controls').hidden) { $('list').replaceChildren(); return; }
      for (const btn of document.querySelectorAll('[data-filter]')) {
        btn.setAttribute('aria-pressed',String(stock === btn.dataset.filter));
        btn.querySelector('span').textContent = data.counts[btn.dataset.filter];
      }
      $('low').textContent = 'Low stock · ' + data.counts.low;
      $('low').setAttribute('aria-pressed',String(stock==='low'));
      $('count').textContent = data.total + (data.total === 1 ? ' product' : ' products');
      $('more').hidden = products.length >= data.total;
      $('list').replaceChildren(...products.map(row));
    }
  };
}
