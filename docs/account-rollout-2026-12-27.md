# MobDeals customer accounts and email

27 December 2026 · [Shop account page](https://shop.mobdeals.co.ke/account)

## Production

Cloudflare Pages deployed the shop from `fb48d08` with accounts enabled. The existing Supabase project already allowed new signups and required email confirmation. New and returning customers enter a single-use email code. Resend sends the code from **MobDeals Kenya <accounts@hello.mobdeals.co.ke>** on a verified domain.

The Resend key is an encrypted shop production secret. The marketing site and shop previews have no Resend key. The shop retained its chat configuration. No database migration or payment changes were needed.

Signed-in shoppers can select **Email me a copy of this order request** in the [cart](https://shop.mobdeals.co.ke/cart). The server calculates the estimate from the shop catalogue and sends it to the verified address. Guest checkout remains available. The email does not confirm an order, payment or stock reservation. Fulfilment updates remain disabled until a trusted order system is connected.

## Live verification

| Check | Result |
| --- | --- |
| Registration | Two new accounts completed email verification in Chrome at 360 px and 1440 px. |
| Returning customer | A fresh browser session signed into the first account with a new code. Reloading the account page preserved the session. |
| Email delivery | Resend recorded all three codes and one order-request copy as delivered across Yahoo and Gmail. Delivery means the receiving server accepted the message. Inbox placement was not checked. |
| Cart | The mobile test confirmed the emailed catalogue total and estimate wording. The test prevented navigation to WhatsApp. No order was placed. |
| Logout | The browser cleared the cookie and returned to the signed-out form. Supabase showed two verified test accounts and zero remaining sessions for them. |
| Abuse controls | Immediate resend returned 429. Reusing a consumed code and requesting a copy while signed out returned 401. Cross-origin requests and unauthorized status events returned 403. |
| Browser security | The session cookie had Secure, HttpOnly and SameSite=Strict with a lifetime of at most one hour. Account responses had no-store. Checks found no configured Resend, Supabase service role, Cloudflare API or Gemini key in seven live resources or 570 built assets. |

All 18 release tests passed in a clean checkout. Astro reported zero errors, warnings or hints. Lint passed and the production build generated 550 pages.

## Capacity and operations

- The private quota table has row-level security. Anonymous and signed-in browser roles cannot execute the reservation function. The shop recorded four mail reservations for the four test messages.
- The shop allows up to 80 mail attempts per rolling 24 hours, including up to 60 codes. It spaces sends by at least one second and limits each address to one code per minute and four per hour. That permits at most 2,480 attempts over 31 days. [Resend Free](https://resend.com/pricing) allows 100 emails a day and 3,000 per month. The account listed seven messages at verification time.
- The linked database measured 16 MB and two users had signed in within 31 days. [Supabase Free](https://supabase.com/pricing) includes 500 MB of database space and 50,000 monthly active users. These project checks do not measure other projects or organization-wide usage.
- Cloudflare analytics showed 1,332 Pages Functions requests and zero invocation errors across two scripts from midnight UTC to about 18:14 UTC. The two 99th-percentile CPU times were 4.700 ms and 9.545 ms. The higher value was close to the [Workers Free](https://developers.cloudflare.com/workers/platform/limits/) 10 ms allowance. Monitor [Pages Functions metrics](https://developers.cloudflare.com/pages/functions/metrics/) as traffic grows. The 100,000 daily request allowance is shared. The shop routes only `/api/*` through Functions.
- These figures are a snapshot. Other consumers can use shared quotas, and rejected API calls still count toward Cloudflare requests. The tests did not measure peak memory or simulate sustained load.

To pause new sign-ins and order emails, set `ACCOUNTS_ENABLED=false` on shop production and redeploy the current release. Leave chat and guest checkout in place. See [runtime configuration](accounts-and-chat.md) for the full setup.
