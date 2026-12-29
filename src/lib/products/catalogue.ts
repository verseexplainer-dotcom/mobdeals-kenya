import { getCategoryPresentation } from '@config/catalog';
import { categoryNavigation } from '@config/navigation';
import { getAllProducts, getProductsByCategory, productCategories } from '@data/products';
import { productMatchesCatalogFilter, type Product, type ProductCategory } from '@lib/products';

export const pageSize = 24;
export interface Listing {
  base: string;
  products: Product[];
  category?: ProductCategory;
  filterLabel?: string;
  title: string;
  description: string;
}

export function catalogueListings(): Listing[] {
  const catalog = getAllProducts();
  const firstRow = productCategories.flatMap(({ slug }) =>
    catalog.filter(product => product.category === slug).slice(0, 1));
  const listings: Listing[] = [{
    base: '/shop',
    products: [...firstRow, ...catalog.filter(product => !firstRow.includes(product))],
    title: 'Shop Electronics',
    description: 'Browse laptops, printers, monitors, tablets, projectors, software, UPS systems and other electronics available from MobDeals.'
  }];
  for (const category of productCategories) {
    const base = '/category/' + category.slug;
    const products = getProductsByCategory(category.slug);
    const presentation = getCategoryPresentation(category.slug);
    listings.push({ base, products, category, title: presentation.seoTitle, description: presentation.seoDescription });
    const links = categoryNavigation.find(item => item.href === base)?.links ?? [];
    for (const { label, href } of links) {
      if (!href.startsWith(base + '/')) continue;
      const filter = href.slice(base.length + 1);
      const matches = products.filter(product => productMatchesCatalogFilter(product, filter));
      if (!matches.length) continue;
      const title = ['HP', 'Lenovo', 'Dell', 'Kyocera', 'Epson'].includes(label)
        ? label + ' ' + category.label : label;
      listings.push({
        base: href, products: matches, category, filterLabel: label, title,
        description: `Browse ${title} from MobDeals Kenya and compare prices, condition and key specifications.`
      });
    }
  }
  return listings;
}

export function pagePath(base: string, page: number) {
  return page === 1 ? base : base + '/page/' + page;
}

export function cataloguePages() {
  return catalogueListings().flatMap(({ products, ...listing }) => {
    const total = products.length;
    // Map each listing to its existing low-price static batches. Live edits
    // can move a card between batches without rebuilding the whole shop.
    const priceOrder = total > pageSize
      ? [...products].sort((a, b) => a.price.amount - b.price.amount).map(p => p.slug).join(' ')
      : undefined;
    return Array.from({ length: Math.max(1, Math.ceil(total / pageSize)) }, (_, index) => ({
      ...listing, listingOrder: products.map(p => p.slug).join(' '), priceOrder, total, page: index + 1, pathname: pagePath(listing.base, index + 1),
      products: products.slice(index * pageSize, (index + 1) * pageSize)
    }));
  });
}
