# Shop account and assistant configuration

The shop stays static. Only the shop Pages Functions need runtime bindings. Leave both feature flags off until the environment is ready. Never expose server secrets to Astro or the marketing deployment. For local development use an ignored `.dev.vars` and an isolated database.

## Shared prerequisites

Apply `supabase/migrations/20261224000000_chat_usage_windows.sql` to the target database. The service role alone can reserve operations. Set `SUPABASE_URL` to the Supabase project origin without a trailing slash. Bind `SUPABASE_SERVICE_ROLE_KEY` and a fresh random 32-byte `CONTACT_HMAC_KEY` as secrets. Set `SHOP_ORIGIN` to the exact shop origin, by default `https://shop.mobdeals.co.ke`. Keep preview secrets separate.

## Accounts and transactional email

Enable email authentication and signup in Supabase with email confirmation required. Set `PUBLIC_SUPABASE_ANON_KEY`, the secret `RESEND_API_KEY`, and `RESEND_FROM` using a verified sender such as `MobDeals Kenya <accounts@hello.mobdeals.co.ke>`. Set `ACCOUNTS_ENABLED=true` in the shop runtime. The account page uses the same one-time email code flow for new and returning customers. The browser receives a secure HTTP-only cookie for at most one hour. It never receives the refresh token.

Signed-in shoppers can request an email copy when opening WhatsApp from the cart. The shop cannot observe whether a WhatsApp message gets sent. A copy is an estimate only.

For fulfilment updates, configure a separate random 32-byte `ORDER_EVENT_SECRET` in the shop and trusted order system. On each verified status change, the order system must POST JSON to `/api/account` with `Authorization: Bearer <ORDER_EVENT_SECRET>`. The order system is responsible for validating order ownership before sending the event. No order database or automatic status source exists in the static shop.

```json
{"action":"update","userId":"00000000-0000-4000-8000-000000000000","reference":"MD-123","status":"dispatched"}
```

Supported statuses are `confirmed`, `ready`, `dispatched`, and `cancelled`. The recipient is resolved from the verified Supabase user. Retry 429 or 503 with backoff and the same reference and status. Resend deduplicates the same event within its idempotency window.

## Assistant

Set secrets `GEMINI_API_KEY`, `TURNSTILE_SECRET_KEY`, and an independent random 32-byte `CHAT_SESSION_SECRET`. Add the shop domain to Turnstile and set `PUBLIC_TURNSTILE_SITE_KEY`. Bind Workers AI as `AI` on the shop Pages project and set `CHAT_ENABLED=true`. The first turn requires a valid Turnstile challenge. Later turns use a short-lived signed session. The assistant sends at most three recent messages with a limited catalogue and policy excerpt. Avoid entering personal data. Free-tier Gemini may use prompts to improve its products.

## Capacity and checks

Rolling 24-hour caps allow 80 mail attempts including up to 60 codes, 400 verification attempts, and 60 chat turns including up to 16 Gemini attempts. At most three attempts per minute use Gemini. Other turns go directly to Workers AI. A Gemini timeout or failure gets one fallback attempt. Both models are capped at 320 output tokens. A missing quota service blocks calls. Expired usage records are removed at the next reservation. Only hashed network and subject identifiers, timestamps and operation counters are needed.

These are application ceilings. Check shared project usage and actual quotas before activation. Use free plans without paid overages. If the account has lower limits, reduce the ceilings before launch. Pages requests rejected before database access still count as invocations. Use Cloudflare rate limiting on API traffic to protect that separate quota.

Run `npm test`, `npm run check`, `npm run lint`, and `npm run build`. For browser QA use an isolated shop runtime, local Auth and PostgREST, test Turnstile keys or a test double, and Resend test recipients only. Check verification, sign-out, a cart copy, a trusted update, and simulated Gemini 429, timeout and failure. Confirm no credentials appear in the static build.
