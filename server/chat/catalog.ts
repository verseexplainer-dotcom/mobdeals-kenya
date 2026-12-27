import catalogIndexRaw from '../generated/catalog-index.json' with { type: 'json' };
import policyIndexRaw from '../generated/policy-index.json' with { type: 'json' };

export interface CatalogCategory {
  slug: string;
  label: string;
  eyebrow: string;
  description: string;
}

export interface CatalogProduct {
  id: string;
  slug: string;
  name: string;
  brand: string | null;
  category: string;
  priceKes: number;
  compareAtKes: number | null;
  condition: string;
  conditionLabel: string;
  warranty: string;
  inStock: boolean;
  featured: boolean;
  availabilityNote: string;
  highlights: string[];
  specsSummary: string[];
}

export interface CatalogIndex {
  schemaVersion: number;
  currency: 'KES';
  productCount: number;
  catalogDigest: string;
  categories: CatalogCategory[];
  products: CatalogProduct[];
}

export interface PolicySection {
  id: string;
  path: string;
  title: string;
  summaryEn: string;
  summarySw: string;
  keywords: string[];
}

export interface StoreInfo {
  name: string;
  shortName: string;
  siteUrl: string;
  marketingUrl: string;
  whatsappNumber: string;
  phone: string;
  email: string;
  address: string;
  openingHours: string;
  directionsUrl: string;
}

export interface PolicyIndex {
  schemaVersion: number;
  policyDigest: string;
  store: StoreInfo;
  sections: PolicySection[];
}

const catalogIndex = catalogIndexRaw as CatalogIndex;
const policyIndex = policyIndexRaw as PolicyIndex;
const productsBySlug = new Map(catalogIndex.products.map((product) => [product.slug, product]));

export function getCatalogIndex(): CatalogIndex {
  return catalogIndex;
}

export function getPolicyIndex(): PolicyIndex {
  return policyIndex;
}

export function getCatalogProductBySlug(slug: string): CatalogProduct | undefined {
  return productsBySlug.get(slug);
}
