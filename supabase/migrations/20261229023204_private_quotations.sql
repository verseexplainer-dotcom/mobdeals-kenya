begin;
create table inventory_private.customers (
  id uuid primary key default gen_random_uuid(),
  contact jsonb not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create table inventory_private.document_sequences (
  year int primary key, last_number integer not null check(last_number>0)
);
create table inventory_private.quotations (
  id uuid primary key,
  number text unique not null,
  customer_id uuid not null references inventory_private.customers,
  snapshot jsonb not null,
  status text not null check(status in ('draft','sent','accepted','rejected','expired','converted')),
  revision integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index quotes_date on inventory_private.quotations(updated_at desc,id);
create index quotes_customer on inventory_private.quotations(customer_id);
create table inventory_private.quotation_items (
  quotation_id uuid references inventory_private.quotations,
  position integer not null,
  product_id uuid references public.products on delete set null,
  snapshot jsonb not null,
  primary key(quotation_id,position)
);
create table inventory_private.quotation_events (
  quotation_id uuid references inventory_private.quotations,
  revision integer not null,
  actor text not null,
  status text not null,
  changed_at timestamptz not null default now(),
  primary key(quotation_id,revision)
);
alter table inventory_private.customers enable row level security;
alter table inventory_private.document_sequences enable row level security;
alter table inventory_private.quotations enable row level security;
alter table inventory_private.quotation_items enable row level security;
alter table inventory_private.quotation_events enable row level security;
revoke all on inventory_private.customers,inventory_private.document_sequences,inventory_private.quotations,
  inventory_private.quotation_items,inventory_private.quotation_events from public,anon,authenticated,service_role;
grant select,insert,update on inventory_private.customers,inventory_private.document_sequences,inventory_private.quotations to service_role;
grant select,insert,delete on inventory_private.quotation_items to service_role;
grant select,insert on inventory_private.quotation_events to service_role;

create function public.quote_read(params jsonb) returns jsonb
language plpgsql stable security invoker set search_path='' as $$
declare result jsonb; needle text:=lower(coalesce(params->>'q','')); skip int:=greatest(0,(params->>'offset')::int);
begin
  if params ? 'id' then
    select q.snapshot || jsonb_build_object('id',q.id,'revision',q.revision,'number',q.number,'customerId',q.customer_id,
      'status',case when q.status='sent' and (q.snapshot->>'validUntil')::date < (now() at time zone 'Africa/Nairobi')::date then 'expired' else q.status end,
      'items',(select jsonb_agg(i.snapshot order by i.position) from inventory_private.quotation_items i where i.quotation_id=q.id),
      'history',(select jsonb_agg(e order by e.revision desc) from inventory_private.quotation_events e where e.quotation_id=q.id))
      into result from inventory_private.quotations q where q.id=(params->>'id')::uuid;
  elsif params->>'kind'='customers' then
    select coalesce(jsonb_agg(c),'[]') into result from (
      select id,contact from inventory_private.customers where strpos(lower(contact::text),needle)>0
      order by updated_at desc,id limit 20 offset skip) c;
  else
    select coalesce(jsonb_agg(c),'[]') into result from (
      select id,number,snapshot->'customer'->>'name' as name,snapshot->'total' as total,
        case when status='sent' and (snapshot->>'validUntil')::date < (now() at time zone 'Africa/Nairobi')::date then 'expired' else status end as status
      from inventory_private.quotations where strpos(lower(number||' '||(snapshot->'customer'->>'name')),needle)>0
        and (not (params ? 'customerId') or customer_id=(params->>'customerId')::uuid)
      order by updated_at desc,id limit 20 offset skip) c;
  end if;
  return result;
end $$;

create function public.quote_write(doc jsonb, actor_email text) returns uuid
language plpgsql security invoker set search_path='' as $$
declare
  item_id uuid:=(doc->>'id')::uuid;
  customer uuid:=(doc->>'customerId')::uuid;
  existing inventory_private.quotations%rowtype;
  target text:=doc->>'status';
  today date:=(now() at time zone 'Africa/Nairobi')::date;
  yr int:=extract(year from today);
  serial_number int;
  payload jsonb:=doc-array['id','customerId','revision','items','status'];
begin
  select * into existing from inventory_private.quotations where id=item_id for update;
  if coalesce(existing.revision,0) is distinct from (doc->>'revision')::int then raise sqlstate 'PT409'; end if;
  if target='draft' then
    if existing.id is not null and existing.status<>'draft' then raise sqlstate 'PT409'; end if;
    if jsonb_array_length(doc->'items') not between 1 and 50 then raise invalid_parameter_value; end if;
    if customer is null then
      insert into inventory_private.customers(contact) values(doc->'customer') returning id into customer;
    elsif not exists(select 1 from inventory_private.customers where id=customer) then raise invalid_parameter_value;
    end if;
    if existing.id is null then
      insert into inventory_private.document_sequences values(yr,1)
        on conflict(year) do update set last_number=inventory_private.document_sequences.last_number+1 returning last_number into serial_number;
      insert into inventory_private.quotations(id,number,customer_id,snapshot,status)
        values(item_id,'MD-QT-'||yr||'-'||lpad(serial_number::text,greatest(4,length(serial_number::text)),'0'),customer,payload,'draft');
    else
      update inventory_private.quotations set snapshot=payload,customer_id=customer,revision=revision+1,updated_at=now() where id=item_id;
      delete from inventory_private.quotation_items where quotation_id=item_id;
    end if;
    insert into inventory_private.quotation_items(quotation_id,position,product_id,snapshot)
      select item_id,ord,p.id,line from jsonb_array_elements(doc->'items') with ordinality f(line,ord)
      left join public.products p on p.slug=line->>'slug';
  else
    if existing.id is null or target is null or not (
      (existing.status='draft' and target='sent' and (existing.snapshot->>'issued')::date<=today and (existing.snapshot->>'validUntil')::date>=today)
      or (existing.status='sent' and target in ('accepted','rejected') and (existing.snapshot->>'validUntil')::date>=today)
      or (existing.status='sent' and target='expired' and (existing.snapshot->>'validUntil')::date<today)
    ) then raise sqlstate 'PT409'; end if;
    update inventory_private.quotations set status=target,revision=revision+1,updated_at=now() where id=item_id;
  end if;
  insert into inventory_private.quotation_events(quotation_id,revision,actor,status)
    values(item_id,coalesce(existing.revision,0)+1,actor_email,target);
  return item_id;
end $$;
revoke all on function public.quote_read(jsonb), public.quote_write(jsonb,text) from public,anon,authenticated;
grant execute on function public.quote_read(jsonb), public.quote_write(jsonb,text) to service_role;
commit;
