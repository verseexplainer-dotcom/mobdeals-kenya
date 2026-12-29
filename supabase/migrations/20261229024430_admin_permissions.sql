begin;
-- Only ADMIN_EMAIL in the trusted Pages environment can act as owner.
create table inventory_private.staff_events(
  email text not null check(email=lower(trim(email)) and length(email) between 5 and 254),
  revision int not null check(revision>0),
  permission text not null check(permission in ('inventory','content','sales','revoked')),
  actor text not null,
  saved_at timestamptz not null default now(),
  primary key(email,revision)
);
alter table inventory_private.staff_events enable row level security;
revoke all on inventory_private.staff_events from public,anon,authenticated,service_role;
grant select,insert on inventory_private.staff_events to service_role;

create function public.staff_change(address text,expected int,access_level text,operator_email text) returns int
language plpgsql security invoker set search_path='' as $$
declare saved int;
begin
  if address=operator_email then raise invalid_parameter_value; end if;
  insert into inventory_private.staff_events(email,revision,permission,actor)
    select address,expected+1,access_level,operator_email
    where expected=coalesce((select max(revision) from inventory_private.staff_events where email=address),0)
    on conflict do nothing returning revision into saved;
  if saved is null then raise sqlstate 'PT409'; end if;
  return saved;
end $$;

create function public.staff_access(address text,operation text) returns text
language sql stable security invoker set search_path='' as $$
  select permission from (
    select permission from inventory_private.staff_events where email=address order by revision desc limit 1
  ) latest where permission<>'revoked' and (
    operation in ('code','verify','list') or
    (permission='inventory' and operation in ('write','preview','upload','label','product')) or
    (permission='content' and operation in ('contentList','contentSave','upload')) or
    (permission='sales' and operation in ('quoteRead','quoteWrite','orderCreate','orderEvent','interaction','salesRead'))
  )
$$;

create function public.staff_directory(skip_rows integer) returns jsonb
language sql stable security invoker set search_path='' as $$
  select coalesce(jsonb_agg(s),'[]') from (
    select distinct on (email) email,permission,revision,saved_at from inventory_private.staff_events
    order by email,revision desc limit 30 offset greatest(0,skip_rows)
  ) s
$$;

create function public.sales_products(needle text) returns jsonb
language sql stable security invoker set search_path='' as $$
  select coalesce(jsonb_agg(r),'[]') from (
    select slug,name,"priceKes",visible from inventory_private.catalogue
    where visible and "inStock" and strpos(lower(concat_ws(' ',name,brand,id,slug)),lower(needle))>0
    order by name,slug limit 20
  ) r
$$;

create function public.admin_activity(skip_rows int) returns jsonb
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
    order by moment desc,target,revision desc limit 30 offset greatest(0,skip_rows)
  ) a
$$;
revoke all on function public.staff_change(text,int,text,text),public.staff_access(text,text),public.staff_directory(int),
  public.sales_products(text),public.admin_activity(int) from public,anon,authenticated;
grant execute on function public.staff_change(text,int,text,text),public.staff_access(text,text),public.staff_directory(int),
  public.sales_products(text),public.admin_activity(int) to service_role;
commit;
