# MobDeals chat deployment report

27 December 2026 · Shop and marketing sites

## Deployment

Cloudflare Pages rejected the JSON import attributes in the original chat release, `547ade0`. Both projects compile the shared Functions directory. The GitHub container publishing job succeeded independently.

Commit `41b90c2` generates an ES module for the chat catalogue and policy data. The original JSON files remain available for catalogue checks. The module compiled with Wrangler 3.114.17, the compiler used by Pages. All 18 tests in the release checkout passed. Astro reported no errors, warnings or hints. The changed files passed ESLint.

Both Cloudflare production deployments succeeded. The [GitHub container workflow](https://github.com/verseexplainer-dotcom/mobdeals-kenya/actions/runs/52035373028) also passed.

## Production configuration

- The shop uses Gemini first and Workers AI for fallback. Its Turnstile widget is restricted to the shop hostname. Credentials and signing keys are stored as server secrets. The marketing site has no chat credentials.
- Only the usage migration was applied to Supabase. The usage table has row-level security. The backend can reserve capacity. Anonymous and authenticated browser roles cannot execute the reservation function.
- The rolling 24-hour limit is 60 chat turns, including up to 16 Gemini attempts. Each session allows eight questions. Each network prefix allows 16 turns per ten minutes. The service sends at most three requests per minute to Gemini. These limits apply to this application. Other consumers of the same provider accounts share their respective quotas.
- Accounts and transactional email remain disabled. Payment integration was excluded from the release.

## Verification

The [shop](https://shop.mobdeals.co.ke/) shows the assistant launcher. The [chat page](https://shop.mobdeals.co.ke/chat) and capabilities endpoint returned HTTP 200. The runtime reported chat enabled and accounts disabled. An unauthenticated first chat request without a Turnstile token returned HTTP 403 as expected.

Before deployment, isolated tests exercised Gemini and the Workers AI fallback using synthetic shopping questions, including a forced 429 response and a timeout. The production browser check reached Turnstile but did not complete the challenge in automated Chrome. A live answer still needs confirmation from an ordinary browser.

## Accounts and email approval plan

1. Confirm the proposed sender, `MobDeals Kenya <accounts@hello.mobdeals.co.ke>`, and a test inbox controlled by the owner. The sending domain was verified in Resend. No API keys need to be shared in chat.
2. After approval, configure Resend on the shop only, check Supabase email confirmation and activate passwordless accounts. Keep guest checkout available.
3. Test signup, code verification, repeat login, sign-out, expired or invalid codes, rate limiting and an optional order-request copy. Verify delivery in the chosen inbox and confirm that secrets stay out of public assets.
4. Connect fulfilment notifications only when a trusted order source can provide the order reference, verified customer ID and status. Opening WhatsApp does not confirm an order. Until a source exists, limit customer-facing order mail to requested summaries.
5. Report the results and disable accounts if a required check fails. See [runtime setup](accounts-and-chat.md) for configuration and event details.
