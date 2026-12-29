// Shared by the editor, CSV preview and the authenticated Pages Function.
export const slugPattern = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const integer = (value, min = 0) => Number.isInteger(value) && value >= min && value <= 2147483647;

export function productError(p) {
  if (!p || typeof p !== 'object') return 'Invalid product';
  for (const [key, size] of Object.entries({ name: 300, id: 250, slug: 250, brand: 80, category: 80, reason: 240 })) {
    if (typeof p[key] !== 'string' || !p[key].trim() || p[key] !== p[key].trim() || p[key].length > size) return 'Check ' + (key === 'id' ? 'SKU' : key);
  }
  if (!slugPattern.test(p.slug) || !slugPattern.test(p.category)) return 'Use lowercase letters, digits and hyphens for slugs';
  if (!integer(p.revision, -1) || !integer(p.priceKes, 1)) return 'Enter a positive whole KSh price';
  if (p.compareAtKes != null && !integer(p.compareAtKes, p.priceKes + 1)) return 'Regular price must exceed selling price';
  if (['quantity', 'cost', 'threshold'].some(k => p[k] != null && !integer(p[k]))) return 'Use non-negative whole numbers for stock and cost';
  if (typeof p.inStock !== 'boolean' || typeof p.featured !== 'boolean') return 'Check availability and featured fields';
  if (!['New', 'Refurbished', 'Open box', 'Pre-owned'].includes(p.condition)) return 'Check condition';
  if (!['published', 'scheduled', 'draft', 'archived'].includes(p.state)) return 'Check publication status';
  if (p.state === 'scheduled' && (typeof p.publishAt !== 'string' || !Number.isFinite(Date.parse(p.publishAt)))) return 'Choose a publication date';
  for (const [key,size] of Object.entries({ supplier: 200, warranty: 500, specs: 4000, description: 20000, seoTitle: 400, seoDescription: 1000 })) {
    if (p[key] != null && (typeof p[key] !== 'string' || p[key].length > size)) return 'Check ' + key;
  }
  if (!Array.isArray(p.images) || p.images.length > 12 || new Set(p.images).size !== p.images.length ||
      p.images.some(key => typeof key !== 'string' || key.length > 350 || !/^[a-z0-9][a-z0-9._/-]+\.(webp|jpe?g|png)$/.test(key) || key.includes('..'))) return 'Check image paths or duplicates';
  if (['published','scheduled'].includes(p.state) && !p.images.length) return 'Add a photo before publishing';
  return '';
}

export const columns = ['sku','slug','name','brand','category','condition','priceKes','quantity','cost','threshold','supplier','warranty','specs','description','compareAtKes'];
export function readCSV(text) {
  const rows = [];
  let row = [], field = '', quoted = false, closed = false;
  text = text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  for (let i = 0; i <= text.length; i++) {
    const c = text[i] ?? '\n';
    if (quoted) {
      if (c !== '"') field += c;
      else if (text[i + 1] === '"') { field += '"'; i++; }
      else { quoted = false; closed = true; }
    } else if (c === ',' || c === '\n') {
      row.push(field.trim());
      field = ''; closed = false;
      if (row.length > 60) throw Error('Too many columns');
      if (c === '\n') {
        if (row.some(Boolean)) rows.push(row);
        row = [];
      }
    } else if (closed || (c === '"' && field)) throw Error('Unexpected quote in CSV');
    else if (c === '"') quoted = true;
    else field += c;
  }
  if (quoted || rows.length < 2 || rows.length > 51 || rows.some(r => r.length !== rows[0].length)) throw Error('Use a header and 1–50 rows with matching columns and closed quotes');
  return rows;
}

export function csvProducts(rows, mapping) {
  return rows.map(row => {
    const p = Object.fromEntries(columns.map(key => [key, row[mapping[key]] ?? '']));
    for (const key of ['priceKes','quantity','threshold','cost','compareAtKes']) {
      p[key] = p[key] === '' ? null : /^\d+$/.test(p[key]) ? Number(p[key]) : NaN;
    }
    return { ...p, id: p.sku, revision: -1, reason: 'CSV import', images: [], state: 'draft',
      featured: false, inStock: p.quantity > 0, seoTitle: p.name, seoDescription: p.description.slice(0,160) };
  });
}

export function batchError(items) {
  if (!Array.isArray(items) || !items.length || items.length > 50) return 'Choose 1–50 products';
  const ids = new Set(), slugs = new Set();
  for (const [i,p] of items.entries()) {
    const error = productError(p);
    if (error) return 'Row ' + (i+1) + ' · ' + error;
    if (ids.has(p.id.toLowerCase()) || slugs.has(p.slug)) return 'Row ' + (i+1) + ' · Duplicate SKU or slug';
    ids.add(p.id.toLowerCase()); slugs.add(p.slug);
  }
  return '';
}
