# MobDeals Kenya

Static Astro storefront for MobDeals Kenya, a premium electronics ecommerce experience for Nairobi and customers across Kenya.

## Project Overview

This is the canonical MobDeals Kenya storefront repository. It is built with Astro, Tailwind CSS, Supabase client utilities, and a static-first deployment model. It focuses on laptops, smartphones, printers, desktops, monitors, storage, projectors, internet hardware, and related technology buying flows.

The production target is intentionally lean:

- Frontend hosting: Cloudflare Pages on the Cloudflare free tier.
- Data and media: Supabase free tier, using public anon client access only where browser code needs it.
- Product media: Cloudflare Pages serves optimized catalog photos from `public/product-images`. Supabase Storage keeps the original object keys for syncing and staff uploads.
- Runtime model: static Astro output in `dist`; no global SSR.
- Container package: GitHub Container Registry image for portable static serving, separate from the primary Cloudflare Pages frontend.

Current storefront status:

- Home, shop, category, filtered category, brand, search, cart, product detail, support, blog, and policy-style pages are implemented as static Astro routes.
- Product data is generated from the reviewed source CSV and merged product batches into `src/data/products.ts`; the current storefront catalog contains 357 listings.
- Product cards, galleries, specs tables, related products, navigation, footer, homepage sections, and shared UI primitives are implemented as reusable Astro components.
- SEO helpers generate page metadata plus product, breadcrumb, and item-list JSON-LD where applicable.
- Cart behavior is browser-local through `localStorage` and sends checkout inquiries to WhatsApp. There is no backend payment, account, or order system yet.

## Local Setup

Requirements:

- Node.js `>=22.22.3`
- npm

Install dependencies:

```sh
npm install
```

Create the local environment file and provide the Supabase public values:

```sh
cp .env.example .env
```

Start the local dev server:

```sh
npm run dev
```

Build production assets:

```sh
npm run build
```

Preview the production build:

```sh
npm run preview
```

The latest verified production build completed successfully and generated 298 static pages.

## Catalog And Assets

Regenerate catalog data after workbook updates:

```sh
python3 scripts/import_mobdeals_products.py
```

The generated product module is `src/data/products.ts`. Keep the source CSV and `product drop/` local. After each import, [prepare the Pages photos](scripts/README.md#storefront-photos) and include the optimized files with the catalog change. The storefront build does not need to download photos from Supabase.

Committed files under `public/images` are for storefront branding and homepage visuals. Browser code must only use public Supabase anon credentials.

## Repository And Deployment

Repository:

- GitHub: `git@github.com:verseexplainer-dotcom/mobdeals-kenya.git`
- Production branch: `main`
- Package name: `mobdeals-kenya`
- Container image: `ghcr.io/verseexplainer-dotcom/mobdeals-kenya`

Cloudflare Pages settings:

- Framework preset: Astro
- Production branch: `main`
- Build command: `npm run build`
- Build output directory: `dist`

Required public environment variables:

- `PUBLIC_SITE_URL`
- `PUBLIC_SUPABASE_URL`
- `PUBLIC_SUPABASE_ANON_KEY`

Set `PUBLIC_SITE_URL` to the full production origin, including the scheme: `https://shop.mobdeals.co.ke`. Cloudflare Pages reads the Node.js version from `.nvmrc` (`22.22.3`).

Keep secrets such as Supabase service role keys out of Cloudflare Pages public environment variables and out of frontend code.

Push changes to `main` to trigger the connected Cloudflare Pages deployment. Before pushing, run
`npm run check`, `npm run lint`, `npm run build`, `npm audit --omit=dev`, and `npm audit`.

The sitemap is generated at `/sitemap.xml` from the catalog, categories, brands, and published guides.
`public/robots.txt` advertises the shop-domain sitemap, and Pages serves `/account` as an HTTP 301 to `/contact`.

The Supabase database contains the reviewed catalog and ordered image URLs; see `supabase/README.md`
for migration and sync commands. The storefront remains statically generated from `src/data/products.ts`,
so database changes alone do not update published pages: regenerate the catalog and push a new build.

## Project Structure

```text
/
├── ai/          Project planning, prompts, and implementation notes
├── docs/        Architecture and design reference documentation
├── public/      Static assets served as-is
├── scripts/     Catalog import and project automation scripts
├── src/         Astro pages, components, config, styles, and data
├── supabase/    Supabase-related notes and assets
├── Dockerfile   Static build container served by nginx
└── package.json
```

## Release Package

Pushing `main` or a version tag runs the container publishing workflow. Version tags such as `v0.1.0` publish tagged images to GitHub Container Registry.
