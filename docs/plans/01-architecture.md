# 01 · Static shop with a transactional API

[Audit A1–A17](00-audit.md) supplies baseline evidence. This is a proposed contract for MobDeals. Local route names, fields, defaults and bindings below are design choices. Provider names and evidence are distinguished in [05](05-compliance.md). No new external endpoint or price is assumed.

## Boundaries

```mermaid
flowchart TD
  P["Reviewed products.ts + policy text"] --> B["One build and catalog digest"]
  B --> S["Static Astro HTML and assets"]
  B --> I["Server-only price and search projections"]
  S --> C["Local cart"]
  C --> W["WhatsApp enquiry"]
  C --> X["Checkout island"]
  S --> A["Account island"]
  A --> U["Supabase Auth and owner reads under RLS"]
  X --> U
  U --> D[("Postgres")]
  X --> F["Shop Pages Functions /api"]
  A --> F
  I --> F
  F -->|"Service-only transactions"| D
  F -->|"Prompt and query"| M["Daraja"]
  M -->|"Result and confirmation"| F
  O["Authenticated operations and scheduled review"] --> F
  D --> J["Invoice work list"]
  J --> K["Manual eTIMS then certified OSCU"]
  S --> H["Lazy chat island"]
  H --> F
  F -->|"Public snippets and redacted text only"| L["Claude Haiku"]
  H -->|"Reviewed summary"| W
```

**Routing decision (A2–A4).** Yes, including only /api/* in an invocation manifest bypasses the root www redirect for all other paths on the deployment serving www. [Pages routing](https://developers.cloudflare.com/pages/functions/routing/) controls whether Functions run at all. Retain current coverage first. Inventory custom domains, build roots and generated manifests for both deployments. Restrict APIs to the exact shop host and environment, deny unknown hosts, keep production secrets off marketing and previews, and exclude shop handlers from the marketing artifact. Do not register callbacks on www. Prefer moving the www 301 to a tested host redirect rule preserving path and query before narrowing shop invocation. Alternatively leave broad coverage on the verified www project and scope only the separate shop. Test both with real HTTP responses and adapt the source assertion only once equivalent checks exist. Roll back routing independently. Never redirect sensitive API POSTs between origins.

**Proposed layout** (paths in braces denote alternatives).

```text
scripts/build-commerce-index.mjs      build check and projection using Astro-compatible resolution
generated/commerce/                    private build output outside public and dist
functions/api/                        file routes corresponding to the table below
server/{catalog,auth,orders,payments,chat,tax,ops}/   shared modules outside route tree
src/pages/{checkout,account,chat,terms,returns}.astro
src/pages/account/complete.astro      clean PKCE return and cached-301 recovery
src/lib/{checkout,account,chat}/      page-scoped plain TypeScript compiled to JS
src/content/policies/                 reviewed text shared with static pages
supabase/migrations/                  additive revisions in 02
tests/                                Node tests plus explicit integration and browser suites
```

Keep global navigation a static link. No new global SDK, chat widget, order data in HTML, or extra dashboard. Hide transactional actions until a shop capability check succeeds. Use lightweight loading, narrow mobile forms, touch targets, retry with preserved state and WhatsApp without any API dependency. No checkout analytics, replay, ads or attribution on sensitive pages including auth return, support and chat. On other shop pages, persistent tokens are still accessible to same-origin scripts. Before enabling sessions remove untrusted scripts site-wide or isolate them on another origin, enforce tested CSP, and require security sign-off. Page-scoped imports alone cannot isolate localStorage.

## API contracts

All rows below are **new local proposals** under `/api`. JSON over HTTPS except the chat stream. Set no-store, nosniff, no-referrer, strict content type and size limits. Do not echo request bodies. Use a random trace ID and stable error code. Use 400 malformed, 401 invalid session, 403 denied, uniform 404 for inaccessible records, 409 changed terms/state or reused key with different payload, 422 invalid business inputs, 429 with backoff, 503 unavailable. Deny unsupported methods. Verify exact browser Origin for mutations, deny cross-origin reads, validate bearer tokens server-side with Auth and derive identity from verified claims. Invalid supplied auth must fail closed. No implicit guest downgrade. Server-to-server receivers use separate credentials and never an interactive challenge.

**Capabilities.** Generate an unguessable order reference and separate high-entropy guest proof. Client generates proof with secure randomness once per submission, keeps it in sessionStorage and sends it only in a dedicated header. Store only a keyed digest, scope it to one order and expire it. Retry with the same proof and Idempotency-Key even after response loss. Never put proof in WhatsApp, URLs or logs. Lost proof routes to verified claim or support. “Owner” means verified owning user or valid guest proof on an unclaimed order. “Ops” means separately authenticated named staff with MFA, server-verified identity and role allowlist, using a restricted request client. Use an existing identity gateway if available, otherwise keep ops routes disabled pending provisioning. No shared staff token.

| Method and path | Caller and input | Success contract and exceptional behavior |
|---|---|---|
| GET /capabilities | Public, no body | 200 enabled checkout, account and chat flags only. Missing or invalid response leaves static fallback. |
| POST /quote | Guest or user, lines of slug and quantity, pickup or delivery area | 200 reviewed items, KES amounts, catalog digest, indicative total, expiry and unresolved charges. Unknown, disabled or excessive lines fail. No PII or order write. |
| POST /orders | Optional bearer, guest proof if guest, idempotency key, lines, digest, contact, fulfilment choice, terms version and acceptance | 201 pending reference, server estimate and required confirmations. Same key and request returns original. Reprice and reject drift before insert. |
| POST /orders/status | Owner, reference | 200 current state, confirmed breakdown, terms revision, payment eligibility and next poll delay. Rate-limited reconciliation allowed. Never return provider payloads. |
| POST /payments/start | Owner, reference, accepted revision and total, payer mobile, new intent key, anti-abuse proof | 202 pending with poll instructions. Lock and reprice before dispatch. Return existing attempt on duplicate. Block unconfirmed terms, ineligible amounts and unresolved attempts. |
| POST /payments/receipt | Owner, reference, accepted revision, customer-entered code and intent key | 202 review pending, same response for unknown or previously used code. No automatic payment or receipt lookup oracle. |
| POST /events/result/:token | Daraja STK callback, bounded provider body | Authenticated well-formed events, duplicates and unknown IDs receive 200 under five seconds. Persist minimum evidence then reconcile. Invalid token returns generic rejection. |
| POST /events/credit/:token | C2B confirmation, separate token | Same timing and replay rule. Save independently, match a receipt only once. Exact provider acknowledgments and token URL acceptance UNVERIFIED, test before registration. |
| POST /orders/claim | Verified user, reference, chosen verified contact channel, idempotency key | 200 linked or already owned by caller. Require recent verification against the original contact and atomic unclaimed check. Uniform failure otherwise. |
| POST /chat | Short-lived session, text, locale, bounded history, Turnstile proof | 200 text/event-stream with local text, source, done or error events. Abort upstream on disconnect. Quota or challenge failure before stream returns JSON. |
| POST /chat/status | Separate form, reference and matching contact, anti-abuse proof | 200 coarse state and update date only. Uniform miss, throttled. Require additional owner proof or fresh verification if risk warrants, otherwise route to support. No model invocation, no reconciliation. |
| POST /ops/work | Ops role, queue, cursor and optional reference | 200 scoped confirmation, pending, mismatch, refund or invoice work with minimal details and revision. Audit access. |
| POST /ops/decision | Ops role, reference, expected revision, action, evidence reference, reason, key | 200 updated revision. Allowlisted actions cover stock and delivery approval, verified manual settlement, cancellation, fulfilment, documented refund and invoice recording. Dual approval for money adjustments. No arbitrary status assignment. |
| POST /ops/reconcile | Named operator or scoped scheduler identity, bounded batch and cursor | 202 batch summary, due attempts, unmatched credits and invoice jobs leased for retry. Never initiates a new charge. |

Use Supabase Auth directly for email confirmation, sign-in, recovery, Google and logout. Account history uses a paginated RLS-restricted SELECT of orders and lines sorted by creation and ID. No local password or history API. Leave C2B external validation disabled initially. If the registration form requires a validation URL while disabled, confirm approved configuration with Safaricom before proceeding. Do not impersonate validation with a confirmation handler.

## Price, order and payment protocol

1. **Generate once** (A7–A10). Build from getAllProducts with the same alias and environment resolution as Astro, before Functions bundling. Emit deterministic server-only JSON keyed by unique slug with product ID, name, positive integer KES price, condition, warranty, static eligibility and digest. Also produce a small search projection and reviewed policy snippets. Exclude HTML, images, raw JSON-LD and compare-at from payable amounts. Compare projected records and digest to the rendered build. Fail builds on missing or mismatched artifacts. Measure compressed bundle and CPU. Keep the previous matched release.
2. **Recompute twice and at dispatch.** Quote, order and start independently validate exact slugs, limits, positive safe integer quantities, duplicate aggregation, overflow and currency. Ignore any supplied unit price. Use whole KES with exact arithmetic. Snapshot lines, terms, approved delivery charge and tax treatment. No invented fees. Block payment while delivery or stock is unresolved. Staff confirms actual unit, accessories, warranty, final cost and hold expiry (A9–A10). Shopper explicitly accepts the final revision. Expired hold, changed product ID or changed catalog requires fresh review. Keep accepted agreement available as a downloadable copy and deliver it by the approved channel.
3. **Start once.** In a locked transaction reserve one active attempt, persist expected amount, provider, merchant, payer evidence, correlation and key, then call the provider outside the lock. Never retry a possibly transmitted prompt automatically. Store returned CheckoutRequestID uniquely with MerchantRequestID. Lost response or early callback becomes an exception until matched. The submitted reference sent to the provider is a separate short correlation value, never a guest credential.
4. **Receive quickly.** Use neutral HTTPS paths with independent rotating secret segments, redact paths at every logging layer and test accepted characters. Validate type, token and size, then perform a tightly bounded durable inbox insert before 200. Finish matching, Query and DB changes with waitUntil. [Cloudflare limits post-response work](https://developers.cloudflare.com/workers/runtime-apis/context/). An ACK alone offers no durability. On insert timeout meet the ACK target, attempt recovery in waitUntil and raise an independent alert. Require a tested statement recovery process even if both writes fail. If this residual risk is unacceptable require durable queue acceptance before ACK and re-evaluate cost. Do not depend on provider retries.
5. **Prove payment.** Follow [Express](https://developer.safaricom.co.ke/apis/MpesaExpressSimulate) and [Query](https://developer.safaricom.co.ke/apis/MpesaExpressQuery). Use TransactionType CustomerBuyGoodsOnline, BusinessShortCode the onboarded HO/store and PartyB the Till. Parse Body.stkCallback by CheckoutRequestID and named CallbackMetadata.Item entries Amount and MpesaReceiptNumber. Check stored merchant context and MerchantRequestID, exact expected amount and unique receipt. Require a server-initiated matching Query with final ResultCode 0. Submission ResponseCode 0 is insufficient. Query samples omit amount and receipt. Missing success metadata needs independent transaction evidence and matching by operations before credit. Contradictions freeze fulfilment. Never infer payment from the callback token, browser, SMS, reference or Query alone.
6. **Recover without a shopper.** Poll only while visible with increasing delay and jitter, stop on terminal state or UI deadline and show a resume path. Server leases due pending attempts with cooldown and bounded retry budget. Start with a named operator running the work list on a documented cadence plus daily Till-to-ledger comparison. Require a scheduled authenticated sweep or equivalent staffed coverage before broad rollout. Review timeouts, unmatched receipts, callbacks before initiation response and payments after cancellation. No new prompt until previous exposure is resolved.
7. **Manual and alternate rails.** [C2B](https://developer.safaricom.co.ke/apis/CustomerToBusiness) confirmation adds an independent observation keyed by TransID, TransAmount and configured BusinessShortCode. Treat masked payer data as insufficient proof. Validate code, recipient, date, amount, payer/order linkage and unused receipt against official merchant evidence with staff review. Hold unmatched credits separately. Do not assume every STK produces C2B. If STK is unresolved prohibit a second payment path and show support. For non-Safaricom, above-limit or unsupported cases offer WhatsApp for approved bank transfer, hosted card or documented deposit arrangements. Keep partial balances unpaid, never split automatically or collect card details. Defer integrated deposits and Paystack until separately contracted and tested. See [05](05-compliance.md) for limits.

**State transitions** — pending → paid → awaiting_stock_confirmation → fulfilled. Initial confirmation gates charging. The post-payment state is a final physical recheck when a hold needs renewal, otherwise paid → fulfilled after handover evidence. Pending → cancelled only with no unresolved exposure. Paid, awaiting_stock_confirmation or fulfilled → refunded only after verified full manual refund, linked credit note review and audit. Stock failure opens refund review, never a downgrade to unpaid. Late credit on cancelled, partial, excess or duplicate funds require separate exception resolution. Payment attempt state remains independent. Commit settlement, transition history and one invoice job atomically. Manual eTIMS from the first taxable event, including off-site sales. Phase 4 automates via certified OSCU, subject to earlier tax points in [05](05-compliance.md).

## Accounts and assistance

- Separate account/checkout client with persistSession and refresh enabled, PKCE return on /account/complete, exact redirect allowlists per environment, scrub auth parameters before page scripts. Remove the 301 only with the account release (A6). Provide a direct fresh link for cached clients. Use verified email and Google first, custom SMTP with sender authentication, rate controls and recovery tests. See [SMTP](https://supabase.com/docs/guides/auth/auth-smtp) and [Google](https://supabase.com/docs/guides/auth/social-login/auth-google). Phone OTP requires a later approved provider. No automatic linkage using typed contact or editable metadata. Require a fresh verified matching channel plus reference, no bulk claims. Review old, changed, shared or recycled contacts manually. Revoke guest proof on claim.
- Keep one device cart (A8). Login re-reads latest storage and merges only genuinely unsaved changes once by slug, revalidates and asks about any price/quantity conflicts. Never add two snapshots of the same cart. No cloud cart. Clear private views and proof on logout, offer cart clearing on shared devices. On settlement remove only purchased quantities if the original cart revision still matches.
- Lazy-load /chat on interaction. Disclose AI and external processing before send in English and Kiswahili. Search the versioned compact public index locally in the Function, cache by digest, send only top matches plus reviewed policy excerpts. Later wrap the same lookups as bounded read-only search_products and get_product tools. No arbitrary URLs, SQL, write tools, privileged client or customer records in model context. Keep status form outside the conversation. Treat prompt, history, retrieved text and output as untrusted. Render plain text, validate links and prices against the projection and buffer complete claims before display. Stock, discounts and unsupported facts go to staff.
- Use [Claude streaming](https://platform.claude.com/docs/en/build-with-claude/streaming) with a pinned available [Haiku-tier model](https://platform.claude.com/docs/en/about-claude/models/overview). Suggested starting caps are 600 characters per message, eight turns, four retrieved products and 300 output tokens. Validate [Turnstile server-side](https://developers.cloudflare.com/turnstile/get-started/server-side-validation/) with action and hostname. Use short-lived signed sessions, atomic shared session and pseudonymous network counters, reserve worst-case spend before each call and settle actual usage. Fail closed on unavailable counters or budget. No transcript storage by default. “Talk to a human” constructs a short editable local summary without personal data, codes or tracking and opens WhatsApp only after review.

## Configuration register

These are proposed internal names except public values evidenced in A2/A6. Store runtime secrets only as encrypted [Pages bindings](https://developers.cloudflare.com/pages/functions/bindings/) in the consuming shop environment. No production secrets in builds, tests, previews, marketing or PUBLIC_* variables. Credentials managed directly by Auth stay in its encrypted provider settings. Rotate with overlap, audit and revoke after draining pending work.

| Scope | Values |
|---|---|
| Public build | PUBLIC_SITE_URL, PUBLIC_SUPABASE_URL, PUBLIC_SUPABASE_ANON_KEY, PUBLIC_TURNSTILE_SITE_KEY. No privileged key. |
| Private runtime config | SHOP_ORIGIN, SUPABASE_URL, CHECKOUT_ENABLED, ACCOUNTS_ENABLED, CHAT_ENABLED, PAYMENT_PROVIDER (daraja only active, paystack disabled), MPESA_BASE_URL, MPESA_BUSINESS_SHORT_CODE, MPESA_TILL_NUMBER, MPESA_MAX_KES, CALLBACK_ORIGIN, OPS_ISSUER, OPS_AUDIENCE, OPS_ROLE_ALLOWLIST, QUOTE_TTL_SECONDS, RECONCILE_INTERVAL_SECONDS. |
| Encrypted shop secrets | SUPABASE_SERVICE_ROLE_KEY, CONTACT_HMAC_KEY, GUEST_PROOF_KEY, MPESA_CONSUMER_KEY, MPESA_CONSUMER_SECRET, MPESA_PASSKEY, RESULT_TOKEN, CREDIT_TOKEN, TURNSTILE_SECRET_KEY, CHAT_SESSION_KEY, ANTHROPIC_API_KEY. Add scoped proxy and scheduler credentials only if selected. |
| Chat and tax settings | CLAUDE_MODEL, CHAT_MESSAGE_LIMIT, CHAT_TURN_LIMIT, CHAT_OUTPUT_LIMIT, CHAT_RATE_LIMIT, CHAT_DAILY_BUDGET, ETIMS_MODE (manual or approved OSCU). Exact OSCU secrets UNVERIFIED until onboarding. |
| Provider consoles | Supabase Auth SMTP credentials, Google client credentials and exact redirects. Staff identity provider, MFA and permitted subjects. No duplication in browser configuration. |

Pin MPESA_BASE_URL to approved TLS hosts, block redirects and user overrides, and bind each attempt to its original provider. Only introduce an authenticated fixed-egress proxy if Safaricom confirms the need. The service key bypasses RLS. Separate user-scoped reads from server-only writes, never forward a caller JWT into the privileged client. Modules in one Pages deployment share a trust boundary. Require isolated runtime credentials before allowing untrusted extensions.
