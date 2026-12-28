-- The import pipeline owns products. Keep operator edits in an independent
-- append-only ledger so a later import cannot silently undo a saved change.
begin;
create schema if not exists inventory_private;
revoke all on schema inventory_private from public, anon, authenticated;
grant usage on schema inventory_private to service_role;

create table inventory_private.edits (
  slug text not null check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  revision integer not null check (revision > 0),
  price_kes integer not null check (price_kes > 0),
  in_stock boolean not null,
  edited_at timestamptz not null default now(),
  primary key (slug, revision)
);
alter table inventory_private.edits enable row level security;
revoke all on inventory_private.edits from public, anon, authenticated, service_role;
grant select, insert on inventory_private.edits to service_role;

create function public.inventory_latest()
returns table(slug text, revision integer, price_kes integer, in_stock boolean, edited_at timestamptz)
language sql stable security invoker set search_path = '' as $$
  select distinct on (e.slug) e.slug, e.revision, e.price_kes, e.in_stock, e.edited_at
  from inventory_private.edits e order by e.slug, e.revision desc
$$;

create function public.inventory_save(item_slug text, expected_revision integer, amount integer, available boolean)
returns integer language sql volatile security invoker set search_path = '' as $$
  insert into inventory_private.edits (slug, revision, price_kes, in_stock)
    select item_slug, expected_revision + 1, amount, available
    where expected_revision = coalesce((select max(e.revision) from inventory_private.edits e where e.slug = item_slug), 0)
    on conflict do nothing returning revision
$$;
revoke all on function public.inventory_latest(), public.inventory_save(text,integer,integer,boolean)
  from public, anon, authenticated;
grant execute on function public.inventory_latest(), public.inventory_save(text,integer,integer,boolean)
  to service_role;
commit;
