# MobDeals SEO release checklist

## Before publishing

Run `npm run check`, `npm run check:marketing`, `npm run lint`, `npm test`, `npm run build`, `npm run build:marketing` and `npm run verify:sites`. The last command checks both build directories. Keep existing product slugs stable. If a slug changes, redirect its old URL to the exact replacement and test both the original marketing URL and the shop URL.

## After publishing

1. Open [Search Console](https://search.google.com/search-console). Select the verified domain property for mobdeals.co.ke or verify both HTTPS URL-prefix properties. In Sitemaps, check the last read date and status for [marketing](https://mobdeals.co.ke/sitemap.xml) and [shop](https://shop.mobdeals.co.ke/sitemap.xml). Submit either sitemap if missing.
2. Use URL Inspection and Test Live URL on the [shop](https://shop.mobdeals.co.ke/shop), [page two](https://shop.mobdeals.co.ke/shop/page/2), [HP laptops](https://shop.mobdeals.co.ke/category/laptops/hp), [HP printers](https://shop.mobdeals.co.ke/category/printers/hp) and a [product](https://shop.mobdeals.co.ke/products/hp-elitebook-840-g6-8th-gen). Check that indexing is allowed and the declared canonical matches the inspected URL. Request indexing for important updated pages. Google chooses its own crawl schedule.
3. Run the product URL through [Rich Results Test](https://search.google.com/test/rich-results). Compare the offer, availability, image and price with the page. Check Search Console product reports for errors after recrawling.
4. Export the Page indexing report’s 404 examples for each host. Follow each old URL and check its final destination. Send any unmatched URLs and the closest genuine replacements for review. Leave removed products without equivalents as 404 or 410. Avoid broad homepage redirects.
5. In GA4 Realtime, after granting analytics consent, follow a marketing product link into the shop, add to cart and open WhatsApp without sending. Check for a continuous visit and confirm which events arrive. Treat a WhatsApp click as an enquiry. Confirmed sales require separate evidence.
6. Compare Search Console clicks and impressions by page and query after 7 and 28 days against comparable dates before the release. Watch indexing, duplicate canonical reports and 404 trends.

## Details needed from the business

Confirm the public address, map pin, hours and holiday exceptions against Google Business Profile. Supply delivery regions, fees, cutoff times, handling and transit windows plus the published returns policy, including condition restrictions, return period, method and fees. Use only confirmed terms for structured data. Check Merchant Center account and checkout eligibility before activating listings for a WhatsApp ordering flow.
