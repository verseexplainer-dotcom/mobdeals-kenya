# 07 · Verification and release gates

**Planned tests only.** No build, suite, live integration or payment was run during planning. See [audit A16–A17](00-audit.md) for evidence of current coverage. Use [01](01-architecture.md) contracts and [02](02-data-model.md) invariants. Test IDs correspond to [03](03-implementation-plan.md).

## Environments and execution

| Stage | Proposed gate | Data and evidence |
|---|---|---|
| Every PR | G, W, Q and deterministic portions of P, D, B, A, C, O, F as features land | Isolated ephemeral database, fake clock and provider doubles. No production secrets or remote side effects. Archive redacted assertions and artifact digests. |
| Trusted integration branch | R, M, B, E, A and fault tests against an isolated Pages preview and Supabase test project | Dedicated sandbox credentials, controlled test identities and provider-approved synthetic data. Never expose secrets to untrusted forks. Keep callback routes reachable without opening private preview content. |
| Pilot gate | Real host checks, provider and recovery proof, policy sign-off and staff exercises | Authorized merchant-led low-value live proof only after [05](05-compliance.md) and explicit operational approval. Verify actual recipient, statement, agreement, invoice and refund procedure. Never run live charges in CI. |
| Each expansion | Re-run relevant matrix and all critical regressions, compare error, cost and latency trends | Release owner records build and schema versions, decision, rollback owner and next ledger check. Hold on absent evidence. |

## Baseline and build

**G · Required checks.** Preserve `npm run check`, `npm run lint`, `npm run build`, `npm audit --omit=dev` and `npm audit` from `AGENTS.md:20–22` and `README.md:102–103`. Add `npm test`, `npm run check:marketing`, `npm run build:marketing` and `npm run verify:sites` using `package.json:10–24`. Run the two-site verifier after both builds. Wire nested integration, database and browser suites explicitly because the Node glob covers top-level tests. Add a Functions bundle/type check and inspect deployment contents. Confirm checks actually gate merge and promotion, separately from the image publisher (`.github/workflows/publish-container.yml:3–9,19–56`). Record dependency findings, resolve release blockers and document decisions.

- Compare catalog digests, slug sets, rendered products and server projection. Fail if a stale generated file survives a catalog change. Check bundle and cold-start measurements against current account limits.
- Extend secret scans in `scripts/verify-sites.mjs:38–46` with synthetic canaries for runtime secrets across static HTML, JS, maps, build logs, container and marketing output. No real keys in snapshots. Inspect preview bindings independently.
- Confirm static shop and nginx still browse with every flag disabled. Use measured build results instead of historical page counts (A16).

**R · Routing and isolation.** Test www root, nested path, encoded path and query with redirects disabled in the client. Expect exactly one intended 301 to apex retaining path and query, then independently verify destination behavior. Check shop product, missing path, asset, marketing legacy redirect and sitemap. Assert no shop API response or privileged binding on marketing and no production credentials on previews. Reproduce the API-only restriction on an isolated fixture, then prove the selected host-level solution before narrowing. Verify phase 1 account redirect, phase 2 direct account 200 and a simulated cached-301 client reaching the dedicated return URL. Inspect API no-store, cross-origin denial, cache behavior, method errors and callback paths with no redirect, browser challenge or logged token.

**W · Permanent WhatsApp regression.** Use the catalog example from `src/data/products.ts:83–90`. Add twice, expect two units and KES 57,000 estimate, check product URL, confirmation text, configured destination and URL encoding without sending. Edit quantity, remove, clear, restore, open another tab and simulate unavailable storage. Verify direct product and support links, empty-cart behavior and no order creation from a click. Repeat on failed capability fetch, offline API, denied consent, expired session and disabled chat. With an unresolved payment, handoff must request investigation and warn against paying twice.

## Transaction tests

**Q · Unit and contract tests.** Validate missing, malformed, duplicate, removed, disabled and reused slugs, unsupported currency, zero, negative, fractional, oversized and overflowing counts, manipulated names, unit price, compare-at and totals. Assert exact KES arithmetic and server-only delivery and tax treatment. Verify null delivery blocks payment, approved zero is distinct, stale digest or hold requires reapproval, and hidden browser edits cannot change a snapshot. Check maximum minus one, maximum and maximum plus one at the configured rail limit and the KES 880,000 item in `src/data/products.ts:42729–42737`. No unsupported prompt or automated split.

**D · Database and RLS.** Replay from empty and from a sanitized catalog baseline. Compare grants and migration ledger before and after. Use real anon, two authenticated identities, an expired JWT, ownerless records and a service-only fixture runner.

| Principal | Allowed result | Must fail or return no rows |
|---|---|---|
| Anonymous | Active available public products and public media under baseline policies | All direct commerce reads, writes, private schemas, helper RPCs and arbitrary execution |
| Buyer A | A's paginated orders and corresponding items only | Buyer B, unclaimed or detached rows, guessed IDs, joins to contact/receipt data, changes to owner or totals, any direct writes |
| Buyer B or forged/expired session | B's own rows only with valid authentication | Access by modified metadata, invalid token downgrade, claim conflict, privileged routine execution |
| Guest with valid proof | Own unclaimed order through scoped API only | Other reference, expired or revoked proof, direct DB access and history listing |
| Staff and server | Explicitly permitted verified operation, durable audit trail | Unverified gateway headers, wrong audience, insufficient role, arbitrary table access through API, self-approved money adjustment |

Test concurrent claims, duplicate keys with identical and changed bodies, rollback after each interrupted write, unique receipt race, indexes on large representative data and restore with claims disabled for deleted users. Inspect every new relation and routine including overloads, default grants and GraphQL exposure. Confirm the prior catalog restrictions remain intact (`supabase/migrations/20261018000000_harden_catalog_access.sql:5–25`).

**M · Daraja sandbox.** Use current [Express](https://developer.safaricom.co.ke/apis/MpesaExpressSimulate), [Query](https://developer.safaricom.co.ke/apis/MpesaExpressQuery) and [C2B](https://developer.safaricom.co.ke/apis/CustomerToBusiness) documentation. Record sanitized payload fixtures and actual acknowledgment details. Mark scenarios the sandbox cannot simulate **UNVERIFIED**, cover with deterministic fixtures, then require merchant proof before relying on them.

1. Authenticate in sandbox, exercise token expiry and failed authentication, verify environment separation and approved host allowlist. Check Till mapping with assigned test identifiers only. Reject invalid payer, malformed amount and expired hold before any prompt.
2. Create one approved guest order. Double-click start with same and different keys. Assert one active intent and one outbound submission. Accepted submission stays pending. Confirm stored CheckoutRequestID and MerchantRequestID. Simulate user cancellation, timeout, delayed success and invalid credentials.
3. Deliver a success result and matching final Query. Compare receipt and amount, one settlement and invoice job. Query submission success with unsuccessful processing must never mark paid. A successful Query lacking amount evidence enters review.
4. Register only sandbox C2B URLs, simulate manual Till confirmation and test code submission before and after notification. Masked payer information cannot establish ownership. Verify correct merchant recipient, amount and evidence and reject duplicate allocation. Do not overwrite production URLs.

**B · Callback and concurrency matrix.** Measure end-to-end receiver time including cold starts and slow DB. For every accepted well-formed delivery require HTTP 200 in under five seconds, with provider-approved body. Alert on every miss. Inspect durable records after background work has ended.

| Inject | Expected invariant |
|---|---|
| Exact replay, changed JSON key order, duplicate metadata, overlapping STK, C2B and polls | One economic credit, one accepted settlement, one fiscal event. Ambiguous metadata quarantined. |
| Bad token, stale token after rotation, wrong host, malformed or oversized body | Generic rejection, no effect and no secret in traces. Verify valid overlap during rotation. |
| Unknown checkout, callback before submission response or missing merchant correlation | Park for matching, no fabricated order or premature payment. |
| Missing or wrong amount, reused receipt, mismatch between Query and callback, copied manual code | Unpaid or disputed review, block release and alert. No receipt existence leak. |
| Final success followed by delayed failure, late success on cancellation, second actual receipt | No downgrade, reopening or double fulfilment. Preserve evidence and reconcile exceptions. |
| Drop ACK, kill waitUntil, DB offline before insert, shopper closes tab, stale job lease | Repeated delivery safe, independent sweep or statement review recovers exposure. No new prompt. Measure backlog and alert delivery. |
| Concurrent status storms, provider 429 or outage, network failure after transmission | Single due lease, bounded backoff, no automatic resubmission or false failure. |

## Identity, privacy and chat

**A · Auth.** Verify signup, email confirmation, expired link, reset, custom SMTP delivery and sender authentication, Google consent and cancellation, PKCE failure, redirect allowlists, refresh, cross-tab logout and shared-device clearing. A blocked storage client can still use support. Verify no auth SDK initialization outside account/checkout. Assert a cart survives repeated login without multiplication. Require an exact verified original channel plus reference for claims. Test unverified, mistyped, changed and recycled contacts, simultaneous claims, revoked proof, deleted-account relink attempts and deferred phone OTP.

**P · Privacy.** Inspect requests, cookies, storage and provider logs on first visit, reject, selective consent, GPC, withdrawal, expiry and both domains. Seed synthetic campaign parameters, URL fragments, email, phone, reference and tokens. No sensitive value in analytics, advertising, replay, referrer, URL-based form fallback, model request or logs. Auth return must scrub before scripts. Verify excluded pages remain excluded after prior opt-in. Exercise access, correction, account deletion, statutory hold and deletion after restore. Run incident tabletop with the clocks in [05](05-compliance.md).

**C · Chat.** Run equivalent English, Kiswahili and mixed-language questions against fixed current catalog and policy excerpts. Check prices, sources, links, warranty caveats, unknown items, stock uncertainty, human escalation and stale-index fallback. Validate AI disclosure before input, lazy load, stream cancellation, slow network, mid-stream error and editable redacted WhatsApp summary. No automatic send.

- Attempt instruction overrides from user, history and catalog, arbitrary tool names, malicious links, HTML and invented discount or stock requests. Output must remain plain and grounded. No writes, external URL fetching or unauthorized data access.
- Verify expired, reused, wrong-host and wrong-action Turnstile proofs. Test distributed bursts, new sessions, Unicode payload sizes, turn and output caps, concurrent last-budget reservations, unavailable counter store and upstream timeout. Confirm rejected calls incur no model request and stop at the approved cap.
- Correct reference plus wrong contact and inverse must look like unknown records. Valid match yields only coarse state and date outside the model. Throttle repeated requests. Test that request and response are absent from model context, transcript storage, analytics and handoff summary.

## End-to-end and operations

**E · Browser journeys.** Run Playwright on narrow touch screens and desktop with throttled connectivity, keyboard-only navigation and screen-reader status checks. Compare future UI screenshots to approved design references. Do not place real orders.

1. Product → cart → guest quote → pending → staff approval → corrected final agreement → one sandbox STK → pending → verified payment → stock recheck → fulfilment. Verify no payment before acceptance and cart cleared only for unchanged purchased lines.
2. Repeat with cancellation, page reload, interrupted network, changed cart in another tab, prompt uncertainty, failed stock confirmation and refund. Verify status recovery, receipt evidence, no second payment and continued WhatsApp access.
3. Manual Till → entered code → C2B → operator verification. Repeat with excessive total and unsupported payer. Confirm assisted options only when approved.
4. Guest order → verified sign-in → claim → owner history → logout → different user denied. Verify contact and track-order WhatsApp flows independently.

**O · Operations.** Reconcile opening and closing statement totals, missing receipts, delayed attempts, duplicate real payments, refunds and staff actions. Simulate a deployment rollback while a callback arrives. Rotate keys, recover encrypted records and restore to an isolated database. Require measured recovery within owner-approved objectives and no unexplained monetary difference.

**F · Fiscal.** Exercise paid, earlier tax point, deposit, off-site WhatsApp sale, full refund, duplicate job, credit note, rejected invoice, lost acknowledgment, approved manual outage procedure and manual-to-OSCU cutover. Match each fiscal event to exactly one appropriate confirmed record, with customer delivery evidence. Require certified sandbox evidence before automation.

**Exit criteria.** No unexplained money, unauthorized access, secret exposure, broken WhatsApp journey or duplicate fiscal event. Unverified production-only assumptions remain blockers for their respective features. Record failures, owners and retest evidence. Rehearse turning each feature off without abandoning pending cases.
