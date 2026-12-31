# Mobile inventory admin

The admin and shop are separate Cloudflare Pages projects. The admin is a small static page with a same-origin POST handler. The production admin hostname and a verified, server-configured owner email are required by default. See [expanded operations](admin-operations.md) for current release flags, staff permissions and managed products. Sign-in uses the existing rate-limited Supabase one-time code and Resend flow. Sessions use a host-only, HTTP-only cookie with a maximum lifetime of one hour.

## Daily workflow

1. Open https://admin.mobdeals.co.ke on a phone. Sign in with the authorised email and code when prompted.
2. Search by model, SKU or the eight-character reference shown on each row. Check the display and condition if several variants have the same name.
3. Enter a whole KSh price, toggle availability or do both. Tap **Save** on that row. A change of 30% or more needs confirmation.
4. Wait for the saved message. If a save is unconfirmed, refresh and verify before retrying. Refresh discards unsaved drafts after confirmation. A conflicting update requires a fresh copy.

The admin lists the published catalogue from the same generated index used by the shop. Deploy both projects from the same revision when product membership changes. Each save appends both values under the product slug with a revision number. Imports cannot overwrite the history. Keep slugs stable and never reuse one for a different device. To correct a mistake, save the previous values as a new edit.

## Original inventory-only deployment

- Verify the linked MobDeals Supabase project and inspect remote migration history. Apply only the new inventory migration in this change. The linked project's history has gaps for two older catalogue migrations. Reconcile these independently before a full database push. Do not use an indiscriminate include-all push. The existing account mail quota migration must be present.
- In the shop Pages production environment set `INVENTORY_ENABLED=true` alongside its existing server-only Supabase configuration. Deploy the shop and check that `GET /api/inventory` returns current products. Without the flag the shop uses build-time prices. Enable the shop before publishing the admin.
- In the separate `mobdeals-admin` Pages project configure production-only secrets `ADMIN_EMAIL`, `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `PUBLIC_SUPABASE_ANON_KEY`, `RESEND_API_KEY`, `RESEND_FROM`, a private random `CONTACT_HMAC_KEY` of at least 32 characters and `ACCOUNTS_ENABLED=true`. Never put these bindings on the marketing project. Keep privileged credentials off preview deployments.
- From the merged checkout run `npm run build:admin`, then `cd admin` and `../node_modules/.bin/wrangler pages deploy ../output/admin --project-name=mobdeals-admin --branch=main`. The working directory selects the admin Functions tree. The project uses direct uploads. The shop's Git deployment does not deploy this project.
- Check the custom domain, verify sign-in and compare a product with the shop. Use a test database for simulated edits. A missing session should return 401 for a list request from the admin page, and other origins should get 403.

The public inventory endpoint only returns slug, price, stock and category. The shop refreshes data on page load and when it regains visibility. Cart checkout and the product WhatsApp action recheck inventory. The browser updates visible offers and product structured data. Static HTML and previews that do not run JavaScript still reflect the build-time catalogue. WhatsApp enquiries remain available if live verification fails.

When the inventory-only RPC returns HTTP 402, the shop returns `{ snapshotDate, offers }` instead of the live array. Old clients reject this shape rather than quoting a stale total. New clients label prices as last known, respect sold-out items and send only unpriced WhatsApp enquiries. This does not enable admin writes, email orders or a fallback for the managed catalogue, where visibility may have changed. Each request tries live inventory first.

Refresh `src/data/inventory-snapshot.ts` from a reviewed export of `select slug, price_kes, in_stock from public.inventory_latest() order by slug` when prices change or the catalogue is reimported. Replace the complete override list and export date together. The snapshot also sets the initial HTML prices; it is not a background sync.

For rollback, disable admin access first. Disabling the shop flag reverts displayed values to the imported catalogue, so reconcile outstanding edits before doing this. The private ledger remains intact.
