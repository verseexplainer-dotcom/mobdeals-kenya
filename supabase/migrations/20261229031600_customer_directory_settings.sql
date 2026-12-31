begin;
-- Keep customer history free of duplicate contact details. Issued documents own their snapshots.
create table inventory_private.directory_events (
  customer_id uuid not null references inventory_private.customers(id),
  revision integer not null check (revision > 0),
  actor text not null,
  saved_at timestamptz not null default now(),
  primary key(customer_id, revision)
);
create table inventory_private.document_defaults (
  revision integer primary key check (revision > 0),
  settings jsonb not null check(jsonb_typeof(settings)='object'),
  actor text not null,
  saved_at timestamptz not null default now()
);
alter table inventory_private.directory_events enable row level security;
alter table inventory_private.document_defaults enable row level security;
revoke all on inventory_private.directory_events, inventory_private.document_defaults from public,anon,authenticated,service_role;
grant select,insert on inventory_private.directory_events, inventory_private.document_defaults to service_role;

create function public.customer_save(customer_key uuid, details jsonb, previous jsonb, operator_email text)
returns uuid language plpgsql security invoker set search_path='' as $$
begin
  if nullif(trim(details->>'name'),'') is null or coalesce(details->>'type','') not in ('Individual','Company')
    then raise invalid_parameter_value; end if;
  if previous is null then
    insert into inventory_private.customers(id, contact) values(customer_key, details) on conflict do nothing;
  else
    update inventory_private.customers set contact=details, updated_at=now()
      where id=customer_key and contact=previous;
  end if;
  if not found then raise sqlstate 'PT409'; end if;
  insert into inventory_private.directory_events(customer_id,revision,actor)
    select customer_key,coalesce(max(revision),0)+1,operator_email
    from inventory_private.directory_events where customer_id=customer_key;
  return customer_key;
end $$;

create function public.document_settings() returns jsonb
language sql stable security invoker set search_path='' as $$
  select coalesce((select settings || jsonb_build_object('revision',revision)
    from inventory_private.document_defaults order by revision desc limit 1),'{"revision":0}'::jsonb)
$$;
create function public.settings_save(expected int, details jsonb, operator_email text) returns int
language plpgsql security invoker set search_path='' as $$
declare saved int;
begin
  insert into inventory_private.document_defaults(revision,settings,actor)
    select expected+1,details,operator_email
    where expected=coalesce((select max(revision) from inventory_private.document_defaults),0)
    on conflict do nothing returning revision into saved;
  if saved is null then raise sqlstate 'PT409'; end if;
  return saved;
end $$;

revoke all on function public.customer_save(uuid,jsonb,jsonb,text),public.document_settings(),
  public.settings_save(int,jsonb,text) from public,anon,authenticated;
grant execute on function public.customer_save(uuid,jsonb,jsonb,text),public.document_settings(),
  public.settings_save(int,jsonb,text) to service_role;

create or replace function public.staff_access(address text,operation text) returns text
language sql stable security invoker set search_path='' as $$
  select permission from (
    select permission from inventory_private.staff_events where email=address order by revision desc limit 1
  ) latest where permission<>'revoked' and (
    operation in ('code','verify','list') or
    (permission='inventory' and operation in ('write','preview','upload','label','product')) or
    (permission='content' and operation in ('contentList','contentSave','upload')) or
    (permission='sales' and operation in ('quoteRead','quoteWrite','customerSave','settingsRead','orderCreate','orderEvent','interaction','salesRead'))
  )
$$;

create or replace function public.admin_activity(skip_rows int) returns jsonb
language sql stable security invoker set search_path='' as $$
  select coalesce(jsonb_agg(a),'[]') from (
    select saved_at as moment,actor,'Staff · '||permission as change,email as target,revision from inventory_private.staff_events
    union all select edited_at,actor,'Inventory',slug,revision from inventory_private.edits
    union all select saved_at,actor,'Content · '||status,slug,revision from inventory_private.content_revisions
    union all select e.changed_at,e.actor,'Quotation · '||e.status,q.number,e.revision
      from inventory_private.quotation_events e join inventory_private.quotations q on q.id=e.quotation_id
    union all select e.at_time,e.actor,'Order · '||e.event,o.reference,e.revision
      from inventory_private.order_events e join inventory_private.orders o on o.id=e.order_id
    union all select created_at,actor,'Enquiry · '||source,id::text,1 from inventory_private.interactions
    union all select saved_at,actor,'Customer contact',customer_id::text,revision from inventory_private.directory_events
    union all select saved_at,actor,'Settings','Document defaults',revision from inventory_private.document_defaults
    order by moment desc,target,revision desc limit 30 offset greatest(0,skip_rows)
  ) a
$$;
commit;
