import { formatProductPrice } from './products/format';

type Detail = { name: string; brand: string; condition: string; specs: string; image: string; compareAtKes: number | null; featured: boolean };
type Offer = { detail?: Detail; price: number; inStock: boolean; category: string };
export type Inventory = Map<string, Offer> & { snapshotDate?: string };
let lastVerified: Inventory | undefined;
const money = (amount: number) => formatProductPrice({ amount, currency: 'KES' });

export async function fetchInventory(): Promise<Inventory> {
  const response = await fetch('/api/inventory', { cache: 'no-store', signal: AbortSignal.timeout(5000) });
  if (!response.ok) throw new Error('Inventory unavailable');
  const payload = await response.json();
  const live = Array.isArray(payload);
  const rows: [string, number, boolean, string, Detail?][] = live ? payload : payload.offers;
  if (!Array.isArray(rows) || !rows.length) throw new Error('Empty inventory');
  const inventory: Inventory = new Map(rows.map(([slug, price, inStock, category, detail]) => {
    if (!Number.isSafeInteger(price) || price < 1 || typeof inStock !== 'boolean') throw new Error('Invalid offer');
    return [slug, { price, inStock, category, detail }];
  }));
  if (live) {
    lastVerified = inventory;
    return inventory;
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(payload.snapshotDate)) throw new Error('Invalid snapshot');
  return Object.assign(new Map(lastVerified ?? inventory), { snapshotDate: payload.snapshotDate });
}

let current: Inventory | undefined;

export function applyCard(card: HTMLElement) {
  const offer = current?.get(card.dataset.offer!);
  if (!current) return;
  card.hidden = !offer;
  if (!offer) return;
  if (offer.detail) {
    const d = offer.detail;
    const name = card.querySelector('h3')!;
    name.textContent = d.name;
    card.querySelector('.summary')!.textContent = d.specs || d.brand;
    card.querySelector('.meta span')!.textContent = d.condition;
    const img = card.querySelector('img')!;
    img.removeAttribute('srcset');
    img.src = d.image;
    img.alt = d.name;
    const frame = card.querySelector<HTMLElement>('[data-product-image]')!;
    frame.dataset.state = 'exact';
    delete img.dataset.fallbackSrc;
    const anchor = card.querySelector('a')!;
    anchor.href = '/products/' + card.dataset.offer;
    anchor.setAttribute('aria-label', d.name + ', ' + money(offer.price));
    card.dataset.previous = String(d.compareAtKes ?? 0);
    const del = card.querySelector('del') ?? document.createElement('del');
    del.textContent = money(d.compareAtKes ?? 0);
    card.querySelector('strong')!.before(del);
  }
  const { price, inStock } = offer;
  const previous = Number(card.dataset.previous);
  const percent = previous > price ? Math.round((1 - price / previous) * 100) : 0;
  const link = card.querySelector('a')!;
  link.setAttribute('aria-label', link.getAttribute('aria-label')!.replace(money(Number(card.dataset.price)), money(price)));
  card.dataset.price = String(price);
  card.querySelector('strong')!.textContent = money(price);
  const stock = card.querySelector<HTMLElement>('[data-stock]')!;
  stock.textContent = !inStock ? 'Out of stock' : current.snapshotDate ? 'Check availability' : 'In stock';
  stock.classList.toggle('available', inStock && !current.snapshotDate);
  const saving = card.querySelector<HTMLElement>('.saving');
  if (saving) {
    saving.textContent = '−' + percent + '%';
    saving.hidden = !percent;
  }
  const del = card.querySelector('del');
  if (del) del.hidden = !percent;
  const home = card.closest('.shop-home section');
  if (home) card.hidden = !inStock || (home.getAttribute('aria-labelledby') === 'budget-title' && price >= 25000);
}

function updateDetail(panel: HTMLElement, offer?: Offer, snapshotDate?: string) {
  const button = panel.querySelector<HTMLButtonElement>('[data-cart-add]')!;
  const link = panel.querySelector<HTMLAnchorElement>('.purchase-actions a')!;
  const product = JSON.parse(button.dataset.cartProduct!);
  const stock = panel.querySelector<HTMLElement>('.stock')!;
  const note = panel.querySelector<HTMLElement>('.note')!;
  const available = Boolean(offer?.inStock);
  // If a refresh fails, never re-enable an item already known to be sold out.
  button.disabled = button.hidden = offer ? !available : Boolean(button.hidden);
  const confirm = !offer || (available && Boolean(snapshotDate));
  stock.classList.toggle('unavailable', !available || confirm);
  stock.textContent = confirm ? 'Check availability' : available ? 'In stock' : 'Out of stock';
  note.textContent = snapshotDate ? 'Last known price. Confirm price and stock on WhatsApp.' :
    !offer ? 'Live price and stock unavailable. Please confirm on WhatsApp.' :
    available ? 'In stock. Confirm current availability and delivery timing before payment.' : 'Ask when this item will be back in stock.';
  link.textContent = confirm ? 'Check on WhatsApp ↗' : available ? 'Order on WhatsApp ↗' : 'Ask about restocking ↗';
  const message = !offer || confirm ? 'Please confirm price and availability for ' + product.name :
    available ? 'I would like to order ' + product.name + ' (' + money(offer.price) + ')' :
      'When will ' + product.name + ' be back in stock?';
  const url = new URL(link.href);
  url.searchParams.set('text', 'Hi MobDeals Kenya, ' + message + ' ' + location.origin + location.pathname);
  link.href = url.href;
  if (!offer) return;
  const { price } = offer;
  product.price.amount = price;
  button.dataset.cartProduct = JSON.stringify(product);
  const oldAmount = Number(panel.querySelector<HTMLElement>('[data-item-price]')!.dataset.itemPrice);
  panel.querySelector<HTMLElement>('[data-item-price]')!.dataset.itemPrice = String(price);
  panel.querySelector('.pricing strong')!.textContent = money(price);
  const previous = Number(product.price.compareAtAmount);
  const saving = panel.querySelector<HTMLElement>('.pricing span');
  if (saving) {
    saving.hidden = panel.querySelector('del')!.hidden = !(previous > price);
    saving.textContent = previous > price ? 'Save ' + money(previous - price) : '';
  }
  document.querySelectorAll('[data-detail-price]').forEach(el => { el.textContent = money(price); });
  const schema = document.querySelector('[data-product-schema]')!;
  const data = JSON.parse(schema.textContent!);
  data.offers.price = price;
  if (confirm) delete data.offers.availability;
  else data.offers.availability = 'https://schema.org/' + (available ? 'InStock' : 'OutOfStock');
  schema.textContent = JSON.stringify(data);
  document.querySelectorAll<HTMLMetaElement>('meta[name="description"],meta[property="og:description"],meta[name="twitter:description"]')
    .forEach(meta => { meta.content = meta.content.replace(money(oldAmount), money(price)); });
}

export function initializeInventory() {
  const panel = document.querySelector<HTMLElement>('[data-detail-slug]');
  if (!panel && !document.querySelector('[data-offer], [data-shop-grid], [data-search-grid]')) return;
  let pending: Promise<Inventory | undefined> | undefined;
  const refresh = async () => {
    if (pending) return pending;
    pending = fetchInventory().catch(() => undefined);
    const inventory = await pending;
    pending = undefined;
    if (panel) updateDetail(panel, inventory?.get(panel.dataset.detailSlug!), inventory?.snapshotDate);
    if (!inventory) {
      document.querySelectorAll('[data-stock]').forEach(stock => {
        if (stock.classList.contains('available')) {
          stock.textContent = 'Check availability';
          stock.classList.remove('available');
        }
      });
      return;
    }
    current = inventory;
    const specimen = document.querySelector<HTMLElement>('[data-offer]') ??
      document.querySelector<HTMLTemplateElement>('template[data-search-product-template]')?.content.querySelector<HTMLElement>('[data-offer]');
    if (specimen && document.querySelector('[data-search-grid]')) {
      for (const [slug, offer] of inventory) {
        if (!offer.detail || document.querySelector('template[data-search-product-template="' + CSS.escape(slug) + '"]')) continue;
        const template = document.createElement('template');
        template.dataset.searchProductTemplate = slug;
        const card = specimen.cloneNode(true) as HTMLElement;
        card.dataset.offer = slug;
        template.content.append(card);
        document.body.append(template);
      }
    }
    document.querySelectorAll<HTMLElement>('[data-offer]').forEach(applyCard);
    document.querySelectorAll<HTMLTemplateElement>('template[data-search-product-template]').forEach(template => {
      const card = template.content.querySelector<HTMLElement>('[data-offer]');
      if (card) applyCard(card);
    });
    document.querySelectorAll<HTMLElement>('.shop-home section').forEach(section => {
      if (!section.querySelector('[data-offer]')) return;
      section.hidden = !section.querySelector('[data-offer]:not([hidden])');
    });
    document.querySelectorAll<HTMLElement>('[data-hero-slide]').forEach(slide => {
      const prices = [...inventory.values()].filter(item => item.category === slide.dataset.heroSlide && item.inStock);
      const label = slide.querySelector('.eyebrow')!;
      label.textContent = label.textContent!.split(' from KSh ')[0] +
        (prices.length ? ' from KSh ' + Math.min(...prices.map(p => p.price)).toLocaleString('en-KE') : '');
    });
    document.dispatchEvent(new CustomEvent('inventory-ready', { detail: inventory }));
    return inventory;
  };
  const direct = panel?.querySelector<HTMLAnchorElement>('.purchase-actions a');
  if (panel && direct) {
    direct.addEventListener('click', async event => {
      if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
      event.preventDefault();
      if (direct.hasAttribute('aria-busy')) return;
      direct.setAttribute('aria-busy', 'true');
      const before = current?.get(panel.dataset.detailSlug!);
      const latest = (await refresh())?.get(panel.dataset.detailSlug!);
      direct.removeAttribute('aria-busy');
      if (latest && before && (before.inStock !== latest.inStock || before.price !== latest.price)) {
        panel.querySelector('.note')!.textContent = 'Price or stock changed. Review the update, then tap WhatsApp again.';
        return;
      }
      location.assign(direct.href);
    });
  }
  void refresh();
  document.addEventListener('visibilitychange', () => { if (!document.hidden) void refresh(); });
  window.addEventListener('pageshow', event => { if (event.persisted) void refresh(); });
}
