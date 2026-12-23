# 03 · Incremental delivery

Use [00](00-audit.md) for baseline line evidence, [01](01-architecture.md) for proposed interfaces, [02](02-data-model.md) for transactions, [05](05-compliance.md) for sign-offs, [06](06-open-questions.md) for dependencies and [07](07-test-plan.md) for test IDs. All file touches are future work. Estimates are engineering person-days including review and tests, excluding provider onboarding, legal work, certification and external waiting. No phase requires a redesign. Ship each behind independent default-off switches and run G and W every phase. Disable new starts first during rollback. Keep callbacks, reconciliation, support and invoice processing alive for existing obligations.

## Phase 0 · Housekeeping and decision record

| Task and effort | Files to touch | Acceptance and tests | Rollback |
|---|---|---|---|
| 0.1 Record the bounded exception, 0.5–1 d | Documents in the edit list below | Scope, credential boundary and stage-specific wording reviewed against A1–A6 and A16. G documentation review. | Revert wording with corresponding flag off. |
| 0.2 Verify deploy isolation, 1–2 d | scripts/verify-sites.mjs, .github/workflows/verify.yml, docs/marketing-site.md, future shop build config | Record both deployments, domains, manifest coverage, secret scope and branch protection. Require G and R on previews. No API-only restriction without www proof. | Restore previous build settings and broad routing. Keep publish workflow independent. |
| 0.3 Fix privacy hazards, 1.5–3 d | src/lib/analytics/{attribution,client,consent-storage,index}.ts, src/layouts/BaseLayout.astro, src/pages/{contact,track-order,cookie-policy,privacy-policy}.astro, public/_headers | No fragment capture, unintended GET of contact data, unapproved attribution, expired consent resurrection or unexpected ads. P and W across shop and marketing. | Disable optional scripts and use plain safe contact links. |

**Exact proposed edits, unapplied.** Replace the indicated text at the activation stated. Publish only accurate present-tense claims. Preserve all other restrictions, especially `ai/context/restrictions.md:3–4,6–10,18–20`.

| Location and time | Replacement wording |
|---|---|
| `ai/context/restrictions.md:5`, phase 0 | “Keep public media and catalog reads on the lowest suitable Supabase tier. Supabase Auth and RLS-protected commerce records are approved for the shop. Obtain budget approval for paid production recovery or capacity.” |
| `ai/context/restrictions.md:11`, phase 0 | “The commerce decision in docs/plans/01-architecture.md permits guest checkout, account authentication, order persistence, payment verification, fiscal processing and read-only AI assistance behind shop-only Pages Functions and scoped Supabase access. Only server functions may write commerce records. Keep WhatsApp available and require a new decision for additional backend scope.” |
| `AGENTS.md:12`, phase 0 | “Keep the cart browser-local and WhatsApp available. Stage optional shop APIs, Auth and read-only chat according to docs/plans/03-implementation-plan.md. Never expose runtime secrets.” |
| `docs/architecture.md:9–10`, phase 0 | “Preserve the www-to-apex 301 and static asset delivery. The shop may run scoped /api/* Pages Functions alongside static Astro pages. The local cart retains WhatsApp. Enabled checkout submits server-priced orders. Supabase protects owner reads with RLS and privileged writes run only in server functions.” |
| `supabase/README.md:84–86`, phase 0 | “Catalog sync credentials stay in the server-side shell. Commerce credentials may also be bound as encrypted runtime secrets to the shop Functions environment. Never expose them to public builds, marketing, browser code or previews connected to production. For missing media, provide SUPABASE_SERVICE_ROLE_KEY in the sync shell only.” |
| `tests/README.md:3–16`, phase 0 | “Run npm test for the Node suite. Follow docs/plans/07-test-plan.md for release checks and staged integration gates. Record page counts per build.” |
| `README.md:12,23`, phase 1 | “Supabase provides public product media and protected commerce storage. Use only public project credentials in browsers.” / “The cart remains local. WhatsApp enquiries work independently of optional server-priced checkout. See docs/plans/01-architecture.md for runtime boundaries.” |
| `README.md:106`, phase 2 | “The shop advertises its sitemap through robots.txt. The /account page handles sign-in and owner history. Use /account/complete for authenticated return flows.” |
| `src/pages/privacy-policy.astro:18,24`, phase 1, then phase 2 | Replace the no-payment sentence with “If you submit checkout, we store your order and use the payment details you provide to request and verify payment.” Replace the cart statement with “A WhatsApp enquiry prepares a message for your review. Submitting online checkout separately creates an order with MobDeals.” At phase 2 add “If you choose an account, we use your verified sign-in details to provide access to your orders.” Complete the reviewed disclosures in 05 before activation. |

**Ship** the privacy and verification corrections with static WhatsApp unchanged. Start merchant, tax and registration checks immediately.

## Phase 1 · Foundation and guest checkout

| Task and effort | Files to touch | Acceptance and tests | Rollback |
|---|---|---|---|
| 1.1 Catalog build, 2–3 d | package.json, scripts/build-commerce-index.mjs, server/catalog/, scripts/verify-sites.mjs, .gitignore | Matched projections built from A7, independent of remote DB, fail closed on drift. G, Q, R. | Restore paired static and Function release with starts disabled. |
| 1.2 Database and staff access, 3–5 d | supabase/migrations/, server/{auth,orders,ops}/, functions/api/ops/, docs/operations.md | Verified migration baseline, restore drill, no public access, role-bound work list and audited confirmation with expiring holds. D, O. | Revoke new access, retain rows and recovery path. |
| 1.3 Quote and checkout, 3–5 d | functions/api/{capabilities,quote,orders*}, src/pages/{cart,checkout,terms,returns,delivery,warranty}.astro, src/components/navigation/Footer.astro, src/lib/checkout/ | Guest submits once, sees final approved total, corrects details and receives agreement copy. Unresolved stock blocks payment. Q, P, E, W. | Disable checkout and retain status access for pending orders. |
| 1.4 Daraja adapter, 3–5 d | server/payments/, functions/api/payments/start.ts, functions/api/events/result/, .env.example (names only) | Approved sandbox contract, one prompt per intent, neutral receiver, durable receipt evidence and matching Query. M, B. | Stop starts, leave receiver and reconciliation operating. |
| 1.5 Reconciliation and fallbacks, 3–5 d | functions/api/{events/credit,payments/receipt,orders/status,ops}/, server/{payments,ops,tax}/, docs/operations.md | Daily matching, unattended browser-close recovery, verified manual receipts, limits and non-Safaricom paths, refunds, fiscal queue and manual eTIMS drill. B, O, F, E. | Disable manual intake and new prompts. Keep statement review and manual invoicing. |
| 1.6 Controlled release, 1–2 d | docs/operations.md, src/pages/{privacy-policy,cookie-policy}.astro, tests/integration/, tests/e2e/ | Signed 05 controls for real data and sales, staffed support, verified production identity and callback reachability. G through F as applicable. | Return to WhatsApp. Contact affected buyers through approved support and reconcile open funds. |

**Ship** sandbox or disabled checkout if any merchant, privacy, stock, refund or invoicing gate is missing. Only permit a bounded live pilot when all applicable gates pass. Do not defer compliance to phase 4.

## Phase 2 · Accounts and order history

| Task and effort | Files to touch | Acceptance and tests | Rollback |
|---|---|---|---|
| 2.1 Auth configuration and session isolation, 2–4 d | supabase/config.toml, src/lib/account/, src/pages/account/complete.astro, public/_headers, docs/operations.md | Exact redirects, verified email, Google, custom SMTP and recovery work in isolated projects. Same-origin script audit passes. A, P, R. | Disable signup and entry links, preserve recovery and logout. |
| 2.2 Owner history and claim, 3–4 d | supabase/migrations/, functions/api/orders/claim.ts, server/auth/, src/pages/account.astro | Only own rows and items, one atomic claim after fresh verification. D, A, E. | Disable claims, revoke SELECT grants if needed and retain linked history. |
| 2.3 Cutover and cart continuity, 1–2 d | public/_redirects, src/components/navigation/Header.astro, src/lib/{cart.ts,checkout/}, src/pages/{contact,privacy-policy,cookie-policy}.astro | Remove account 301, cached redirect escape works, login preserves cart once, guest unaffected. W, R, A, E. | Serve temporary support content without a fresh permanent redirect. Keep guest checkout. |

**Ship** email and Google with phone-only claims deferred to verified support until OTP approval.

## Phase 3 · Bilingual assistant

| Task and effort | Files to touch | Acceptance and tests | Rollback |
|---|---|---|---|
| 3.1 Grounding and policy review, 2–3 d | src/content/policies/, src/pages/{delivery,warranty,terms,returns}.astro, scripts/build-commerce-index.mjs, server/chat/ | English and Swahili fixtures reproduce approved facts, prices and links for the same digest. Q, C. | Remove stale snippets and direct to support. |
| 3.2 Streaming and controls, 3–5 d | functions/api/chat.ts, server/chat/, supabase/migrations/, src/lib/chat/ | Server-side challenge, shared counters, budget reservation, text-safe stream, no transcript writes. C, P, D. | Turn off model calls and revoke chat key. |
| 3.3 Status and handoff, 2–3 d | functions/api/chat/status.ts, src/pages/{chat,privacy-policy,cookie-policy}.astro, src/components/navigation/Footer.astro | AI disclosure, explicit local summary review, limited separate lookup, no PII sent to model. C, A, W, E. | Disable status independently or replace chat link with WhatsApp. |

**Ship** public product help first. Enable status only after authorization tests. Tool-based retrieval is a later optimization if evaluation shows a measurable gap.

## Phase 4 · Fiscal automation, hardening and launch

| Task and effort | Files to touch | Acceptance and tests | Rollback |
|---|---|---|---|
| 4.1 Certified integration, 5–10 d | server/tax/, supabase/migrations/, functions/api/ops/, docs/operations.md | Approved OSCU mappings, one fiscal record per event, credit notes, timeout recovery and manual history reconciliation. F, O. | Pause automation, reconcile in-flight IDs before approved manual issue. |
| 4.2 Reliability and security, 3–5 d | server/, public/_headers, scripts/verify-sites.mjs, .github/workflows/verify.yml, tests/, docs/operations.md | Restore, key rotation, rate and capacity tests, access review, deletion and incident drill meet agreed thresholds. All 07 suites. | Stop affected capability, rotate compromised keys and recover from verified backup with ledger comparison. |
| 4.3 Launch, 1–2 d | docs/operations.md, README.md, policy pages in 05 | Named staff, signed evidence, staged traffic expansion and daily reconciliations without unexplained variances. R, E, O, F, W. | Freeze expansion and new starts, maintain support, callbacks and fiscal duties. |

**Engineering range** — 3–6 + 15–25 + 6–10 + 7–11 + 9–17 = **40–69 person-days**. Re-estimate after merchant and OSCU evidence. External approval lead times are UNVERIFIED.
