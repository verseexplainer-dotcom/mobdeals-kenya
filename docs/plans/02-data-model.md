# 02 · Transactional data model

**Design sketches only.** No migration or executable routine is supplied. Names are internal proposals. Start from [audit A5–A7](00-audit.md). Keep the synced catalog independent and never cascade a catalog edit into a past order. Use the [Supabase RLS guidance](https://supabase.com/docs/guides/database/postgres/row-level-security) and review actual grants, default privileges and exposed schemas on the target first.

## 1. Orders and immutable items

Amounts are whole KES for the first rail. Quantities, line totals and order totals have application bounds below numeric overflow. A null delivery charge means unresolved. Timestamps are UTC instants, presented in Africa/Nairobi. UUIDs are server-generated. References are independent random opaque strings. No public contact columns.

```sql
-- Conceptual DDL, incomplete by design
create schema commerce_private
create table public.orders (
  id uuid primary key, reference text unique not null,
  user_id uuid references auth.users(id) on delete set null,
  state text not null check (state in ('pending','paid','awaiting_stock_confirmation',
                                      'fulfilled','cancelled','refunded')),
  revision bigint not null, catalog_digest text not null,
  items_kes bigint not null check (items_kes > 0),
  delivery_kes bigint check (delivery_kes >= 0),
  total_kes bigint generated always as (items_kes + delivery_kes) stored,
  currency text not null check (currency = 'KES'),
  fulfilment text not null, terms_version text not null,
  hold_until timestamptz, created_at timestamptz not null, updated_at timestamptz not null
)
create table public.order_items (
  order_id uuid references public.orders(id), slug text, product_key text not null,
  title text not null, condition_label text not null, warranty text not null,
  unit_kes bigint not null check (unit_kes > 0), quantity integer not null check (quantity > 0),
  primary key (order_id, slug)
)
create index orders_history on public.orders(user_id, created_at desc, id desc)
create index orders_work on public.orders(state, updated_at)
```

Assume final prices already include applicable tax only after finance approval. Otherwise revise totals and agreements before going live. In the creation transaction assert items_kes equals the sum of unit × quantity. Reject changed items after acceptance, supersede the unpaid order with a fresh agreement instead. Keep tax components and exact approved terms in the private agreement snapshot. For account deletion, revoke proofs and permanently disable claims before unlinking. A null user alone must never imply guest eligibility.

## 2. Private records

All names below are in commerce_private. Abbreviated SQL signatures omit repeated IDs, timestamps, NOT NULL, checks and foreign key syntax. Each order_id references public.orders, each attempt_id references attempts, with restricted deletion unless an explicit retention procedure applies.

```sql
order_contacts(order_id uuid primary key, contact_ciphertext bytea, delivery_ciphertext bytea,
               email_mac bytea, phone_mac bytea, key_version int, proof_mac bytea,
               proof_expires_at timestamptz, claimable boolean, claimed_at timestamptz)
agreements(order_id uuid, revision bigint, snapshot jsonb, terms_digest text,
           confirmed_by text, confirmed_at timestamptz, accepted_at timestamptz,
           delivery_evidence text, primary key(order_id, revision))
request_keys(scope_mac bytea, operation text, key_mac bytea, request_mac bytea,
             resource_id uuid, expires_at timestamptz, primary key(scope_mac, operation, key_mac))
attempts(id uuid primary key, order_id uuid, revision bigint, provider text, merchant text,
         channel text, expected_kes bigint check(expected_kes > 0), payer_mac bytea,
         checkout_id text, merchant_request_id text, state text, submitted_at timestamptz,
         query_outcome text, queried_at timestamptz, next_check_at timestamptz,
         lease_until timestamptz, retry_count int)
inbox(id uuid primary key, provider text, merchant text, kind text, event_mac bytea,
      checkout_id text, receipt_mac bytea, observed_kes bigint, result text,
      received_at timestamptz, processed_at timestamptz, review_reason text,
      unique(provider, merchant, kind, event_mac))
receipts(id uuid primary key, provider text, merchant text, receipt_mac bytea,
         receipt_ciphertext bytea, received_kes bigint check(received_kes > 0),
         observed_at timestamptz, verified_at timestamptz, evidence_ref text,
         unique(provider, merchant, receipt_mac))
settlements(order_id uuid primary key, attempt_id uuid unique, receipt_id uuid unique
            references receipts(id), amount_kes bigint, settled_at timestamptz)
refunds(id uuid primary key, order_id uuid, amount_kes bigint, reason text,
        requested_by text, approved_by text, evidence_ref text unique, completed_at timestamptz)
history(id uuid primary key, order_id uuid, revision bigint, actor text, action text,
        previous_state text, new_state text, reason text, evidence_ref text, created_at timestamptz)
invoice_jobs(id uuid primary key, order_id uuid, fiscal_event text, event_key text unique,
             mode text, state text, external_ref text, next_run_at timestamptz,
             lease_until timestamptz, retry_count int, issued_at timestamptz)
usage_windows(bucket_mac bytea, window_start timestamptz, purpose text, requests bigint,
              reserved_units bigint, actual_units bigint, expires_at timestamptz,
              primary key(bucket_mac, window_start, purpose))
```

Use a composite foreign key binding attempts to the approved agreement and settlements to the same order's attempt. Preserve audit history as append-only under ordinary operations. Only approved staff may retrieve minimum necessary decrypted contacts. Use managed encryption with separately protected, versioned keys for encrypted columns, for example an additional encrypted Pages secret COMMERCE_DATA_KEY with a tested restore/rotation procedure. Use separate purpose-bound keyed digests for lookup, never plain hashes of phone numbers. Preserve receipt uniqueness across key rotation with locked reindex and dual checks. Keep incoming evidence minimal, redact original bodies, retain official evidence in approved private storage. No passwords, PINs, PANs, bearer tokens, full prompts or general-purpose profiles.

```sql
create unique index one_open_attempt on attempts(order_id)
  where state in ('reserved','submitted','unknown','review')
create unique index provider_checkout on attempts(provider, merchant, checkout_id)
  where checkout_id is not null
create index attempts_by_order on attempts(order_id, submitted_at desc)
create index due_attempts on attempts(next_check_at) where state in ('submitted','unknown','review')
create index pending_inbox on inbox(received_at) where processed_at is null
create index inbox_checkout on inbox(provider, merchant, checkout_id)
create index inbox_receipt on inbox(provider, merchant, receipt_mac)
create index history_order on history(order_id, created_at)
create index refunds_order on refunds(order_id)
create index invoices_order on invoice_jobs(order_id)
create index invoices_due on invoice_jobs(next_run_at) where state in ('ready','retry')
create index keys_expiry on request_keys(expires_at)
create index usage_expiry on usage_windows(expires_at)
```

A normalized merchant identity must join HO/store and Till observations for the same account. Deduplicate equivalent event content per channel, then enforce one allocation of a verified receipt across channels. Preserve conflicting observations for review. A typed code is a claim, never a verified receipt reservation. The single-settlement model intentionally disallows automated split/deposit allocation. Manual partials remain review evidence with balances controlled by finance outside automated checkout. Any future allocation table requires a new decision. No background refund execution.

## 3. Privileges and ownership

```sql
alter table public.orders enable row level security
alter table public.order_items enable row level security
revoke all on public.orders, public.order_items from public, anon, authenticated
grant select on public.orders, public.order_items to authenticated

create policy read_own_orders on public.orders for select to authenticated
  using ((select auth.uid()) = user_id)
create policy read_own_lines on public.order_items for select to authenticated
  using (exists (select 1 from public.orders o
                 where o.id = order_items.order_id and o.user_id = (select auth.uid())))

revoke all on schema commerce_private from public, anon, authenticated
revoke all on all tables in schema commerce_private from public, anon, authenticated
-- Repeat for sequences, routine EXECUTE and future object defaults for each creating role.
-- Enable RLS on every private table. No browser policies or public views.
-- For each exposed transactional RPC, within the same DDL transaction:
revoke execute on function public.<operation>(<signature>) from public, anon, authenticated
grant execute on function public.<operation>(<signature>) to service_role
```

Deploy public SELECT grants and policies only in phase 2. No browser INSERT, UPDATE, DELETE or guest SELECT, including for authenticated buyers. Guest proof is checked inside the API. Use small service-only SECURITY INVOKER transaction routines with fully qualified objects, fixed search path, explicit schema USAGE and minimal table grants to the server role. Keep private schema outside Data API exposure. Explicitly revoke default PUBLIC EXECUTE before commit and check every overload. Restrict privilege changes to new objects. Service role bypasses RLS, so every Function must enforce ownership independently. History reads carry the user's JWT through the public client. Never use service credentials to implement arbitrary client filters.

## 4. Atomic operations and migration order

1. **Preflight** — reconcile actual migration history against `supabase/README.md:53–73`, replay existing revisions on an isolated database, capture grants, backups and restore proof. Stop on drift.
2. **Phase 1a** — add schema, order snapshots, contacts, agreements and request keys with RLS and revokes in the same transaction. Add attempts, inbox, receipts, settlements, exceptions via history, refunds and invoice jobs. Create indexes and narrow server routines before enabling traffic.
3. **Phase 1b** — lock the order before acquiring an attempt. Reject stale revision, expired hold or changed key payload. Insert the key and resource atomically. External calls run after commit. For settlement lock order, attempt and receipt in consistent order, validate evidence, exact amount and channel-specific rules in [01](01-architecture.md), then insert settlement, state transition, history and unique invoice job together. A uniqueness conflict returns the existing result only if equivalent. Record contradictions separately. Lease batches using bounded FOR UPDATE SKIP LOCKED with expiry. Resolve ambiguous fiscal submissions by official lookup before retry.
4. **Phase 2** — add owner reads and claim routine. Lock order and contacts together, verify original channel with fresh Auth evidence, require claimable, unowned and eligible age. Set owner once, invalidate proof, record actor and reject competing claim. Do not expose side channels through email search. Use Auth identity alone, no profile table until necessary.
5. **Phase 3** — introduce usage windows and private reserve/settle routines with all limits checked in one transaction. Expire pseudonymous counters and never free a reservation twice. No chat history table.
6. **Phase 4** — add certified fiscal mappings and unique external identifiers only after receiving the specification. Reconcile existing manual invoices first. Validate query plans, grants, retention, backups and restore. Roll back by disabling callers and revoking new access. Keep evidence, migrations and pending reconciliation intact. Use forward fixes for live records.
