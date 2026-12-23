# 06 · Owner decisions in dependency order

The feature decision is recorded in [03](03-implementation-plan.md). These questions concern operating details. Answers are **UNVERIFIED** until the named evidence is obtained. Do not send secrets or identity documents in chat. Record secure references and sign-off dates privately. Baseline A-numbers refer to [00](00-audit.md).

## First dependency

**1. Which legal entity owns the live Till, and who can authorize Daraja for its linked HO/store?** The owner should nominate the Business Admin/Manager to confirm the Till-to-store mapping, enabled products, existing C2B registrations and current go-live requirements directly with Safaricom. This determines whether the proposed rail is viable. Until confirmed, use sandbox fixtures and leave live collection off. See [merchant checklist](05-compliance.md).

## In parallel after kickoff

| Priority and decision | Evidence or decision owner | What it blocks and safe default |
|---|---|---|
| 2. Which entity contracts with buyers, controls data and issues invoices? | Owner, counsel and accountant supply legal identity, ODPC exemption or certificate, employee and turnover assessment, VAT status, eTIMS enrollment and working invoicing method. | Blocks real customer data or sales as applicable. Synthetic previews only. Begin OSCU suitability review now. |
| 3. Which project actually owns www, shop, apex and previews? Can marketing be deployed without shop Functions and secrets? | Cloudflare administrator verifies project roots, domains, route manifests, access controls and current redirect hops (A2–A4). | Blocks production secret binding and route narrowing. Preserve broad existing redirect coverage on www. |
| 4. Who can approve stock, verify receipts, issue refunds and run reconciliation outside checkout hours? | Owner names staff, backup, MFA identity service, least-privilege roles, approval separation, reconciliation cadence and escalation time. | Blocks payment pilot. Staff-assisted confirmation and no unpaid dispatch. No live prompts without coverage. |
| 5. What must buyers accept and when is stock held? | Sales and counsel approve hold duration, delivery calculation, unit-specific warranty and condition, final agreement copy channel, price substantiation, returns, refund timeline and fallback for unavailable stock (A9–A11). | Blocks final quote and STK. Keep all variable charges unresolved until confirmed. |
| 6. What service and recovery budget is acceptable? | Owner sets maximum data loss, recovery time, monthly capacity budget and permitted paid tiers. Operations demonstrates restore and reconciles an outage. | Blocks live persistence. Prefer managed database recovery, measured free edge usage and no optional paid services without approval. |
| 7. Where will each provider process data and for how long? | Privacy lead documents contracts, transfer grounds, notices, DPIA screening, data subject response periods, security log retention, purge dates and incident contacts per [05](05-compliance.md). | Blocks each affected integration. Minimize contact collection, no optional chat logs, no private-page tracking. |

## Before turning on each capability

| Priority and decision | Required evidence | Default while unresolved |
|---|---|---|
| 8. Are direct STK, Query and C2B all approved for this Till? | Following 1, merchant lead confirms payment limits, merchant codes, response formats, allowed callback paths, validation settings, IP policy, fees, status evidence and registration rollback. | Enable only independently proven rails. A typed receipt never unlocks fulfilment. No live alternate provider. |
| 9. Which alternatives can staff actually offer? | Following 4–5 and 8, finance approves bank beneficiary verification, deposit balance and tax treatment, hosted card provider, non-Safaricom support, cancellation and documented refunds. | WhatsApp for assistance, no automatic splitting, card capture or promise of a payment method. |
| 10. How will guest ownership be verified? | Following 7, choose checkout contact requirements, claim lifetime, recently verified email proof, shared-phone disputes and account deletion policy. Confirm SMTP sender, DNS owner, Google OAuth project and session risk acceptance (A6, A13–A14). | Guest remains available. Recommend verified email first, Google next within phase 2, no automated phone claim before OTP. |
| 11. What may the assistant say and spend? | Following 5 and 7, name bilingual reviewer, support number owner, escalation hours, policy sources, status verification threshold, approved model, per-day budget and cost alarm recipient. | Chat disabled until budget and privacy approval. Product-only pilot before status. |
| 12. Who certifies and supports the fiscal integration? | Following 2, accountant confirms tax point, branch and item mappings, exemptions, credit notes, manual downtime process, certified integrator versus self-integration and acceptance evidence. | Use approved manual issuance and matching through cutover. No blind automated resubmissions. |
| 13. Who signs the public launch and can stop payments? | Following applicable gates, record decision makers, pilot exposure cap, acceptable failure rates, support coverage and rollback drill in the release log. | Keep latest proven phase and WhatsApp available. Stop starts on any unexplained monetary variance. |

Independent phase 0 work can proceed without commercial answers. No third-party contact, configuration, deployment or spend is authorized by this planning document.
