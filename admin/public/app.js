import { catalogueTools } from './workspace.js';
const $ = id => document.getElementById(id);
const login = $('login');
const notice = $('notice');
const dashboard = $('dashboard');
const filters = document.querySelectorAll('[data-filter]');
const edits = new Map();
let products = [];
let stockFilter = 'all';
let limit = 20;
let toastTimer;
let saving = false;
let managed = false;
let requestId = 0;
const tools = catalogueTools({ $, api, toast, refresh: () => load() });

function toast(message) {
  clearTimeout(toastTimer);
  $('toast').textContent = message;
  $('toast').hidden = false;
  toastTimer = setTimeout(() => { $('toast').hidden = true; }, 3500);
}

async function api(action, payload = {}) {
  const response = await fetch('/api/inventory', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action, ...payload }), signal: AbortSignal.timeout(15000)
  });
  if (response.ok) return response.json();
  const messages = {
    400: 'Check your entries and try again.',
    401: action === 'verify' ? 'Invalid or expired code. Please try again.' : 'Please sign in again.',
    403: 'Access denied. Check your authorised email address.',
    409: 'This product changed elsewhere. Refresh to see its latest price and stock.',
    429: 'Too many attempts. Wait before trying again.'
  };
  const detail = await response.json().catch(() => ({}));
  throw Object.assign(new Error(detail.message || messages[response.status] || 'Service unavailable. Please retry.'), { status: response.status });
}

function resetCode() {
  $('code').required = false;
  $('code').value = '';
  $('email').readOnly = false;
  $('code-label').hidden = $('reset').hidden = true;
  $('submit-login').textContent = 'Email me a code';
}

function signIn(message = '') {
  resetCode();
  dashboard.hidden = $('logout').hidden = $('retry').hidden = true;
  login.hidden = false;
  notice.textContent = message;
  $('email').focus();
}

$('reset').onclick = () => signIn();
login.onsubmit = async event => {
  event.preventDefault();
  const verify = $('code').required;
  $('submit-login').disabled = $('reset').disabled = true;
  notice.textContent = verify ? 'Checking code…' : 'Sending code…';
  try {
    await api(verify ? 'verify' : 'code', { email: $('email').value, code: $('code').value });
    if (verify) await load();
    else {
      notice.textContent = 'Check your email for your one-time code.';
      $('code-label').hidden = $('reset').hidden = false;
      $('code').required = $('email').readOnly = true;
      $('submit-login').textContent = 'Sign in';
      $('code').focus();
    }
  } catch (error) {
    notice.textContent = error.status ? error.message : 'Connection failed. Please retry.';
  } finally {
    $('submit-login').disabled = $('reset').disabled = false;
  }
};

function discard() {
  return !saving && (!edits.size || confirm('Discard unsaved changes?'));
}

$('logout').onclick = async () => {
  if (!discard()) return;
  try {
    await api('logout');
    edits.clear();
    location.replace('/');
  } catch { toast('Sign out failed. Please try again.'); }
};

async function load(append = false) {
  const id = ++requestId;

  $('retry').hidden = login.hidden = true;
  $('refresh').disabled = true;
  dashboard.inert = !managed;
  notice.textContent = 'Loading inventory…';
  try {
    const data = await api('list', { q: $('query').value, category: $('category').value, sort: $('sort').value,
      stock: stockFilter, state: $('state').value, offset: append ? products.length : 0 });
    if (id !== requestId) return;
    if (!Array.isArray(data.products)) throw new Error();
    managed = Boolean(data.managed);
    products = append ? products.concat(data.products) : data.products;
    $('actions').hidden = !managed;
    if (managed) tools.setData(data);
    // Preserve drafts when re-authenticating after the session expires.
    const category = $('category').value;
    $('category').replaceChildren(new Option('All categories', ''));
    for (const key of data.categories ?? [...new Set(products.map(p => p.category))].sort()) {
      $('category').add(new Option(key === 'ups' ? 'UPS' : key[0].toUpperCase() + key.slice(1), key));
    }
    $('category').value = category;
    notice.textContent = '';
    dashboard.hidden = $('logout').hidden = false;
    render();
  } catch (error) {
    if (id !== requestId) return;
    if (error.status === 401) signIn();
    else {
      notice.textContent = error.status === 503 ? error.message : 'Could not load inventory. Check your connection.';
      $('retry').hidden = false;
    }
  } finally {
    if (id === requestId) dashboard.inert = $('refresh').disabled = false;
  }
}

function row(product) {
  const form = $('row').content.firstElementChild.cloneNode(true);
  const link = form.querySelector('a');
  link.textContent = product.name;
  link.href = 'https://shop.mobdeals.co.ke/products/' + product.slug;
  const details = [product.category === 'ups' ? 'UPS' : product.category[0].toUpperCase() + product.category.slice(1), product.condition, product.display, '#' + product.id.slice(-8)].filter(Boolean);
  form.querySelector('small').textContent = details.join(' · ') + (product.updated ?
    ' · Edited ' + new Date(product.updated).toLocaleDateString('en-KE', { day: 'numeric', month: 'short', year: 'numeric' }) : '');
  if (managed) {
    tools.decorate(form, product);
  }
  const input = form.querySelector('.price input');
  if (managed && product.quantity != null) form.querySelector('.stock').disabled = true;
  const stock = form.querySelector('.stock');
  const save = form.querySelector('.save');
  const feedback = form.querySelector('.feedback');
  const draft = edits.get(product.slug) ?? { price: String(product.priceKes), inStock: product.inStock, revision: product.revision };
  input.value = draft.price;
  input.setAttribute('aria-label', 'Price in KSh for ' + product.name);
  stock.setAttribute('aria-label', 'In stock for ' + product.name);
  input.onfocus = () => input.select();
  function update() {
    draft.price = input.value;
    feedback.textContent = '';
    const changed = draft.price !== String(product.priceKes) || draft.inStock !== product.inStock;
    if (changed) edits.set(product.slug, draft);
    else edits.delete(product.slug);
    stock.setAttribute('aria-checked', String(draft.inStock));
    stock.querySelector('b').textContent = draft.inStock ? 'In stock' : 'Out of stock';
    save.disabled = !changed;
  }
  input.oninput = update;
  stock.onclick = () => { draft.inStock = !draft.inStock; update(); };
  update();
  form.onsubmit = async event => {
    event.preventDefault();
    if (saving || save.disabled) return;
    const priceKes = Number(draft.price.replaceAll(',', ''));
    if (!/^(?:\d+|\d{1,3}(?:,\d{3})+)$/.test(draft.price) || !Number.isSafeInteger(priceKes) ||
      priceKes < 1 || priceKes > 2147483647) {
      feedback.textContent = 'Enter a positive whole price in KSh.';
      input.focus();
      return;
    }
    if (Math.abs(priceKes / product.priceKes - 1) >= 0.3 &&
      !confirm('Change KSh ' + product.priceKes.toLocaleString('en-KE') + ' to KSh ' + priceKes.toLocaleString('en-KE') + '?')) return;
    const reason = managed ? prompt('Reason for this change')?.trim() : '';
    if (managed && !reason) return;
    saving = dashboard.inert = $('logout').disabled = true;
    save.textContent = 'Saving';
    feedback.textContent = '';
    try {
      if (managed) {
        const { product: previous } = await api('product', { slug: product.slug });
        if (previous.revision !== draft.revision) throw Object.assign(Error('Product changed. Refresh and review.'), { status:409 });
        delete previous.history;
        await api('write', { items: [{ ...previous, priceKes, inStock:draft.inStock, reason,
          compareAtKes: previous.compareAtKes > priceKes ? previous.compareAtKes : null }] });
      } else await api('save', { slug: product.slug, priceKes, inStock: draft.inStock, revision: draft.revision });
      Object.assign(product, { priceKes, inStock: draft.inStock, revision: product.revision + 1, updated: new Date().toISOString() });
      edits.delete(product.slug);
      if (managed) await load(); else render();
      toast('Saved · KSh ' + priceKes.toLocaleString('en-KE') + (draft.inStock ? ' · In stock' : ' · Out of stock'));
    } catch (error) {
      save.textContent = 'Save';
      if (error.status === 401) signIn('Session expired. Sign in and check the product again.');
      else feedback.textContent = error.status ? error.message : 'Save unconfirmed. Refresh to check before retrying.';
    } finally {
      saving = dashboard.inert = $('logout').disabled = false;
    }
  };
  return form;
}

function render() {
  if (managed) {
    tools.render(products, stockFilter, row);
    return;
  }
  const terms = $('query').value.trim().toLowerCase().split(/\s+/);
  const category = $('category').value;
  const results = products.filter(p => {
    const text = [p.name, p.id, p.slug, p.category, p.condition, p.display].join(' ').toLowerCase();
    return (!category || p.category === category) && terms.every(term => text.includes(term));
  });
  const matches = (p, filter) => filter === 'all' || (filter === 'in') === p.inStock;
  for (const button of filters) {
    const key = button.dataset.filter;
    button.setAttribute('aria-pressed', String(key === stockFilter));
    button.querySelector('span').textContent = results.filter(p => matches(p, key)).length;
  }
  const visible = results.filter(p => matches(p, stockFilter));
  visible.sort((a, b) => ($('sort').value === 'recent' && (b.updated || '').localeCompare(a.updated || '')) || a.name.localeCompare(b.name));
  $('list').replaceChildren(...visible.slice(0, limit).map(row));
  $('count').textContent = visible.length ? visible.length + (visible.length === 1 ? ' product' : ' products') : 'No matching products';
  $('more').hidden = visible.length <= limit;
}

let debounce;
const refreshResults = () => managed ? void load() : render();
$('low').onclick = () => { stockFilter = stockFilter === 'low' ? 'all' : 'low'; refreshResults(); };
for (const button of filters) button.onclick = () => { stockFilter = button.dataset.filter; limit = 20; refreshResults(); };
$('query').oninput = $('category').onchange = $('state').onchange = $('sort').onchange = () => {
  limit = 20;
  clearTimeout(debounce);
  if (managed) debounce = setTimeout(refreshResults, 300);
  else render();
};
$('more').onclick = () => { if (managed) void load(true); else { limit += 20; render(); } };
$('refresh').onclick = $('retry').onclick = () => { if (discard()) { edits.clear(); void load(); } };
window.addEventListener('beforeunload', event => {
  if (edits.size) event.preventDefault();
});
void load();
