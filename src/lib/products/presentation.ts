import type { Product, ProductSpec, ProductCondition } from './types';

export function getProductConditionLabel(condition: ProductCondition | undefined): string {
  return condition === 'Refurbished' ? 'Ex-UK Grade A Refurbished' : condition ?? '';
}

const allowedSpecificationLabels = new Set([
  'Processor',
  'Generation',
  'Memory',
  'RAM',
  'Storage',
  'Display',
  'Graphics',
  'Touchscreen',
  'Condition'
]);

const unusableValue = /^(?:-|n\/?a|none|null|undefined|not specified|unknown)$/i;

export function getProductDisplaySpecs(product: Product): ProductSpec[] {
  const specifications = product.specs
    .filter((spec) => allowedSpecificationLabels.has(spec.label))
    .map((spec) => ({
      label: spec.label === 'Memory' ? 'RAM' : spec.label,
      value: spec.value.trim()
    }))
    .filter((spec) => spec.value.length > 0 && !unusableValue.test(spec.value));

  if (!specifications.some((spec) => spec.label === 'Condition') && product.condition) {
    specifications.push({ label: 'Condition', value: getProductConditionLabel(product.condition) });
  }

  return specifications.filter((spec, index, all) => all.findIndex((item) => item.label === spec.label) === index);
}

export function getProductDisplaySummary(product: Product): string {
  const details = getProductDisplaySpecs(product)
    .filter((spec) => spec.label !== 'Condition')
    .slice(0, 6)
    .map((spec) => `${spec.label}: ${spec.value}`);

  return details.length > 0
    ? `Key details include ${details.join(', ')}.`
    : 'See the listed price, condition and warranty information, then contact our team to confirm availability.';
}

export function productMatchesCatalogFilter(product: Product, filter: string): boolean {
  const normalizedFilter = filter.replace(/-/g, ' ').trim().toLowerCase();

  if (!normalizedFilter) {
    return false;
  }

  const haystack = `${product.name} ${product.brand ?? ''} ${product.description} ${product.specs
    .map((spec) => `${spec.label} ${spec.value}`)
    .join(' ')}`.toLowerCase();

  return haystack.includes(normalizedFilter);
}

// Keep the model readable when the catalogue title also contains a full spec list.
export function getModelName(name: string): string {
  const model = name.split(/\s+\||\s+(?:Intel (?:Core|Celeron|Pentium|Xeon)|AMD Ryzen|Ex-UK Grade A Refurbished|Brand New)\b/i)[0].trim();
  return model.length >= 5 ? model : name;
}
