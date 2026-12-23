import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';

async function files(root) {
  const entries = await readdir(root, { withFileTypes: true });
  return (await Promise.all(entries.map(async (entry) => entry.isDirectory()
    ? files(`${root}/${entry.name}`) : [`${root}/${entry.name}`]))).flat();
}
for (const [root, origin] of [['dist', 'https://shop.mobdeals.co.ke'], ['dist-marketing', 'https://mobdeals.co.ke']]) {
  const paths = await files(root);
  const headers = await readFile(`${root}/_headers`, 'utf8');
  const htmlPaths = paths.filter((path) => path.endsWith('.html'));
  for (const path of htmlPaths) {
    const html = await readFile(path, 'utf8');
    for (const match of html.matchAll(/(?:href|src|poster)="(\/(?!\/)[^"]*)"/g)) {
      const target = `${root}${decodeURIComponent(new URL(match[1], origin).pathname)}`.replace(/\/$/, '');
      assert([target, `${target}/index.html`, `${target}.html`].some((candidate) => paths.includes(candidate)),
        `Missing local target ${match[1]} in ${path}`);
    }
    // Skip 404 pages and Astro redirect stubs (http-equiv refresh) from canonical check.
    // Redirect stubs are noindex and Astro generates their canonical from astro.config site URL.
    const isRedirectStub = html.includes('http-equiv="refresh"');
    if (path.startsWith('dist/catalogue-order/')) {
      assert(headers.includes('/catalogue-order/*\n  X-Robots-Tag: noindex'));
      assert(html.startsWith('<template data-batch>') && html.includes('data-price='), path);
    } else if (!path.endsWith('/404.html') && !path.endsWith('/404/index.html') && !isRedirectStub) {
      const canonical = html.match(/<link rel="canonical" href="([^"]+)"/);
      assert(canonical, `Missing canonical: ${path}`);
      assert.equal(new URL(canonical[1]).origin, origin, `Wrong canonical: ${path}`);
    }
    for (const match of html.matchAll(/(?:src|poster)="(\/images\/[^"?]+)"/g)) {
      assert(paths.includes(`${root}${match[1]}`), `Missing local image ${match[1]} in ${path}`);
    }
    for (const match of html.matchAll(/<script[^>]*type="application\/ld\+json"[^>]*>(.*?)<\/script>/g)) {
      const schema = JSON.parse(match[1]);
      if (schema['@type'] === 'Product') {
        assert.equal(new URL(schema.offers.url).origin, 'https://shop.mobdeals.co.ke');
        assert(!schema.image?.some((src) => src.includes('/images/home/category-')), 'Representative image must not be presented as exact in Product schema');
      }
    }
  }
  for (const path of paths.filter((path) => /\.(html|js|json)$/.test(path))) {
    const text = await readFile(path, 'utf8');
    assert(!text.includes('SUPABASE_SERVICE_ROLE_KEY'), `Privileged credential reference in ${path}`);
    assert(!text.includes('sb_secret_'), `Secret key in ${path}`);
    for (const token of text.matchAll(/eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/g)) {
      const payload = JSON.parse(Buffer.from(token[0].split('.')[1], 'base64url').toString());
      assert.notEqual(payload.role, 'service_role', `Privileged JWT in ${path}`);
    }
  }
  const sitemap = await readFile(`${root}/sitemap.xml`, 'utf8');
  const urls = [...sitemap.matchAll(/<loc>(.*?)<\/loc>/g)].map((match) => match[1]);
  assert(urls.length > 0);
  assert.equal(new Set(urls).size, urls.length, 'Sitemap contains duplicate URLs');
  const titles = new Set();
  const descriptions = new Set();
  const listedProducts = new Set();
  for (const url of urls) {
    const pathname = new URL(url).pathname;
    const file = pathname === '/' ? '/index.html' : pathname + '.html';
    const html = await readFile(root + file, 'utf8');
    assert(html.includes(`<link rel="canonical" href="${url}"`), `Canonical mismatch: ${url}`);
    assert(!/<meta[^>]*name="robots"[^>]*noindex/i.test(html), `Noindex in sitemap: ${url}`);
    const title = html.match(/<title>(.*?)<\/title>/)?.[1];
    const description = html.match(/<meta name="description" content="([^"]+)"/)?.[1];
    assert(title && !titles.has(title), `Missing or duplicate title: ${url}`);
    assert(description && !descriptions.has(description), `Missing or duplicate description: ${url}`);
    titles.add(title);
    descriptions.add(description);
    if (pathname === '/shop' || pathname.startsWith('/shop/page/')) {
      const grid = html.split('data-shop-grid')[1]?.split('</article>').slice(0, -1) ?? [];
      assert(grid.length > 0, `Missing visible products: ${url}`);
      for (const card of grid) {
        const href = card.match(/href="(\/products\/[^"]+)"/)?.[1];
        assert(href && !listedProducts.has(href), `Missing or repeated product: ${url}`);
        listedProducts.add(href);
      }
    }
    if (pathname.startsWith('/products/')) {
      assert(!html.includes('href="#"'), `Unresolved product link: ${url}`);
      assert(html.includes('"@type":"Product"') && html.includes(`"url":"${url}"`), `Missing product schema: ${url}`);
      assert(sitemap.includes(`<loc>${url}</loc>\n    <image:image>`), `Missing sitemap image: ${url}`);
    }
  }
  const redirects = await readFile(root + '/_redirects', 'utf8');
  const prefix = root === 'dist' ? '' : 'https://shop.mobdeals.co.ke';
  assert(redirects.includes(`/product/* ${prefix}/products/:splat 301`), 'Missing legacy product redirect');
  assert(urls.every((url) => new URL(url).origin === origin), `Mixed sitemap domains in ${root}`);
  assert((await readFile(`${root}/robots.txt`, 'utf8')).includes(`Sitemap: ${origin}/sitemap.xml`));
  if (root === 'dist') {
    assert(!sitemap.includes('<changefreq>'), 'Storefront sitemap should not emit ignored changefreq hints');
    assert(!sitemap.includes('<priority>'), 'Storefront sitemap should not emit ignored priority hints');

    const productHtmlPaths = htmlPaths.filter((path) => path.includes('/products/'));
    const expected = new Set(productHtmlPaths.map(path => path.slice(root.length, -'.html'.length)));
    assert.deepEqual(listedProducts, expected, 'Shop pagination must include each product exactly once');
    assert.deepEqual(new Set(urls.map(url => new URL(url).pathname).filter(path => path.startsWith('/products/'))),
      expected, 'Sitemap must include every product');

    for (const path of htmlPaths) {
      const html = await readFile(path, 'utf8');
      assert(!html.includes('No matching products found'), `Zero-result filter page was generated: ${path}`);
    }
  }
  if (root === 'dist-marketing') {
    assert.equal(urls.length, 1, 'Marketing sitemap must contain only the homepage');
    assert.equal(htmlPaths.length, 2, 'Marketing build must contain only homepage and 404');
    const html = await readFile(`${root}/index.html`, 'utf8');
    assert(html.includes('href="https://shop.mobdeals.co.ke"'));
    assert(html.includes('href="https://shop.mobdeals.co.ke/products/'));
    const middleware = await readFile('functions/_middleware.js', 'utf8');
    assert(middleware.includes("requestUrl.hostname === 'www.mobdeals.co.ke'"));
    assert(middleware.includes("Response.redirect(apexUrl.toString(), 301)"));
  }
  console.log(`${root}: ${htmlPaths.length} pages verified; canonical, sitemap, local media and credential checks passed.`);
}
