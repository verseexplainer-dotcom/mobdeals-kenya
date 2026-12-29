-- Internal orders only. No customer-facing checkout grants or payment processor.
begin;
create table inventory_private.orders(
  id uuid primary key,
  reference text unique not null,
  quote_id uuid unique references inventory_private.quotations,
  customer_id uuid not null references inventory_private.customers,
  document jsonb not null,
  method text not null check(method in ('pickup','delivery')),
  address text not null,
  notes text not null,
  state text not null default 'pending' check(state in ('pending','confirmed','processing','ready','dispatched','delivered','cancelled')),
  revision int not null default 1,
  total bigint not null check(total>0),
  paid bigint not null default 0 check(paid between 0 and total),
  payment text not null default 'unpaid' check(payment in ('unpaid','partial','paid','refunded')),
  created_at timestamptz not null default now(),
  confirmed_at timestamptz,
  updated_at timestamptz not null default now()
);
create index orders_customer on inventory_private.orders(customer_id);
create index orders_date on inventory_private.orders(updated_at desc,id);
create index orders_confirmed on inventory_private.orders(confirmed_at) where confirmed_at is not null;
create table inventory_private.order_items(
  order_id uuid references inventory_private.orders,
  position integer not null,
  snapshot jsonb not null,
  unit_cost int,
  primary key(order_id,position)
);
create table inventory_private.order_events(
  order_id uuid references inventory_private.orders,
  revision int not null,
  actor text not null,
  event text not null,
  amount bigint not null default 0,
  reason text not null,
  at_time timestamptz not null default now(),
  primary key(order_id,revision)
);
create index order_event_date on inventory_private.order_events(at_time) where amount<>0;
create table inventory_private.interactions(
  id uuid primary key,
  customer_id uuid references inventory_private.customers not null,
  source text not null,
  notes text not null,
  follow_up date,
  completed_at timestamptz,
  actor text not null,
  created_at timestamptz not null default now()
);
create index follow_up_due on inventory_private.interactions(follow_up) where completed_at is null;
create index interactions_customer on inventory_private.interactions(customer_id,created_at desc);
alter table inventory_private.orders enable row level security;
alter table inventory_private.order_items enable row level security;
alter table inventory_private.order_events enable row level security;
alter table inventory_private.interactions enable row level security;
revoke all on inventory_private.orders,inventory_private.order_items,inventory_private.order_events,inventory_private.interactions from public,anon,authenticated,service_role;
grant select,insert,update on inventory_private.orders,inventory_private.interactions to service_role;
grant select,insert on inventory_private.order_items,inventory_private.order_events to service_role;

create function public.order_create(doc jsonb,operator_email text) returns uuid
language plpgsql security invoker set search_path='' as $$
declare
  oid uuid:=(doc->>'id')::uuid;
  qid uuid:=(doc->>'quoteId')::uuid;
  customer uuid;
  payload jsonb:=doc->'manual';
  q inventory_private.quotations%rowtype;
begin
  if qid is not null then
    select * into q from inventory_private.quotations where id=qid for update;
    if q.id is null or q.status<>'accepted' or q.revision is distinct from (doc->>'quoteRevision')::int then raise sqlstate 'PT409'; end if;
    payload:=public.quote_read(jsonb_build_object('id',qid))-array['history','revision','status','id','validUntil','issued'];
    update inventory_private.quotations set status='converted',revision=revision+1,updated_at=now() where id=qid;
    insert into inventory_private.quotation_events(quotation_id,revision,actor,status) values(qid,q.revision+1,operator_email,'converted');
  end if;
  customer:=(payload->>'customerId')::uuid;
  if customer is null then
    insert into inventory_private.customers(contact) values(payload->'customer') returning id into customer;
  end if;
  if jsonb_array_length(payload->'items') not between 1 and 50 or (doc->>'method'='delivery' and trim(doc->>'address')='') then raise invalid_parameter_value; end if;
  insert into inventory_private.orders(id,reference,quote_id,customer_id,document,method,address,notes,total)
    values(oid,'MD-OR-'||upper(left(replace(oid::text,'-',''),12)),qid,customer,
      payload-array['items','revision','id','status','customerId','validUntil','issued'],doc->>'method',doc->>'address',doc->>'notes',(payload->>'total')::bigint);
  insert into inventory_private.order_items(order_id,position,snapshot,unit_cost)
    select oid,ord,line,c.cost from jsonb_array_elements(payload->'items') with ordinality f(line,ord)
    left join inventory_private.catalogue c on c.slug=line->>'slug';
  insert into inventory_private.order_events(order_id,revision,actor,event,reason)
    values(oid,1,operator_email,'pending',case when qid is null then 'Manual order' else 'From '||q.number end);
  return oid;
end $$;

create function public.order_event(doc jsonb,operator_email text) returns int
language plpgsql security invoker set search_path='' as $$
declare
  o inventory_private.orders%rowtype;
  action text:=doc->>'event';
  delta bigint:=0;
begin
  select * into o from inventory_private.orders where id=(doc->>'id')::uuid for update;
  if o.id is null or o.revision is distinct from (doc->>'revision')::int or o.state='cancelled' then raise sqlstate 'PT409'; end if;
  if action in ('receipt','refund') then
    if (doc->>'amount')::bigint<=0 or o.state='pending' then raise invalid_parameter_value; end if;
    delta:=(doc->>'amount')::bigint * case when action='receipt' then 1 else -1 end;
    if o.paid+delta not between 0 and o.total then raise invalid_parameter_value; end if;
    o.paid:=o.paid+delta;
    o.payment:=case when o.paid=o.total then 'paid' when o.paid=0 then 'refunded' else 'partial' end;
  elsif (action='cancelled' and o.paid=0 and o.state<>'delivered')
      or (o.state='pending' and action='confirmed')
      or (o.state='confirmed' and action='processing')
      or (o.state='processing' and action=case when o.method='pickup' then 'ready' else 'dispatched' end)
      or (o.state in ('ready','dispatched') and action='delivered') then
    o.state:=action;
  else raise invalid_parameter_value; end if;
  update inventory_private.orders set revision=revision+1,state=o.state,paid=o.paid,payment=o.payment,
    confirmed_at=case when action='confirmed' then now() else confirmed_at end,updated_at=now() where id=o.id;
  insert into inventory_private.order_events(order_id,revision,actor,event,amount,reason)
    values(o.id,o.revision+1,operator_email,action,delta,doc->>'reason');
  return o.revision+1;
end $$;

create function public.sales_read(params jsonb) returns jsonb
language plpgsql stable security invoker set search_path='' as $$
declare result jsonb; customer uuid:=(params->>'customerId')::uuid; skip int:=greatest(0,(params->>'offset')::int);
begin
  if params->>'kind'='notes' then
    select coalesce(jsonb_agg(n),'[]') into result from (
      select i.*,c.contact->>'name' as name from inventory_private.interactions i join inventory_private.customers c on c.id=i.customer_id
      where case when customer is not null then customer=i.customer_id else i.completed_at is null and i.follow_up is not null end
      order by case when customer is null then i.follow_up end,i.created_at desc,i.id limit 20 offset skip) n;
  elsif params ? 'id' then
    select to_jsonb(o)||jsonb_build_object(
      'items',(select jsonb_agg(i.snapshot order by i.position) from inventory_private.order_items i where i.order_id=o.id),
      'history',(select jsonb_agg(e order by e.revision desc) from inventory_private.order_events e where e.order_id=o.id))
      into result from inventory_private.orders o where o.id=(params->>'id')::uuid;
  else
    select coalesce(jsonb_agg(s),'[]') into result from (
      select id,reference,state,payment,total,paid,document->'customer'->>'name' as name from inventory_private.orders
      where (customer is null or customer_id=customer)
        and strpos(lower(reference||' '||(document->'customer'->>'name')),lower(coalesce(params->>'q','')))>0
      order by updated_at desc,id limit 20 offset skip) s;
  end if;
  return result;
end $$;

create function public.customer_interaction(doc jsonb,operator_email text) returns boolean
language plpgsql security invoker set search_path='' as $$
begin
  if doc->>'event'='complete' then
    update inventory_private.interactions set completed_at=now() where id=(doc->>'id')::uuid and completed_at is null;
    if not found then raise sqlstate 'PT409'; end if;
  else
    insert into inventory_private.interactions(id,customer_id,source,notes,follow_up,actor)
    values((doc->>'id')::uuid,(doc->>'customerId')::uuid,doc->>'source',doc->>'notes',(doc->>'followUp')::date,operator_email);
  end if;
  return true;
end $$;

create function public.operations_report(month_start date) returns jsonb
language sql stable security invoker set search_path='' as $$
  with bounds as (
    select month_start::timestamp at time zone 'Africa/Nairobi' as start_at,
      (month_start+interval '1 month') at time zone 'Africa/Nairobi' as end_at
  ), q as (
    select status,(snapshot->>'total')::bigint as total from inventory_private.quotations,bounds
    where created_at>=start_at and created_at<end_at
  ), sold as (
    select o.* from inventory_private.orders o,bounds
    where confirmed_at>=start_at and confirmed_at<end_at and state<>'cancelled'
  ), costs as (
    select s.id,(s.document->>'subtotal')::bigint-(s.document->>'lineDiscounts')::bigint-(s.document->>'discount')::bigint as goods,
      case when bool_and(i.unit_cost is not null) then sum(i.unit_cost::bigint*(i.snapshot->>'quantity')::int) end as cost
      from sold s join inventory_private.order_items i on i.order_id=s.id group by s.id,s.document
  )
  select jsonb_build_object(
    'stock',(select jsonb_build_object('published',count(*) filter(where visible),'out',count(*) filter(where visible and not "inStock"),
      'low',count(*) filter(where visible and quantity between 1 and threshold),'units',sum(quantity),
      'value',sum(quantity::bigint*cost),'unvalued',count(*) filter(where quantity is null or cost is null))
      from inventory_private.catalogue where state<>'archived'),
    'quotes',(select jsonb_build_object('created',count(*),'value',sum(total),'accepted',count(*) filter(where status in ('accepted','converted')),
      'acceptedValue',sum(total) filter(where status in ('accepted','converted')),'converted',count(*) filter(where status='converted')) from q),
    'orders',(select jsonb_build_object('confirmed',count(*),'value',sum(total)) from sold),
    'cash',(select jsonb_build_object('received',sum(amount) filter(where amount>0),'refunded',-sum(amount) filter(where amount<0),'net',sum(amount))
      from inventory_private.order_events,bounds where amount<>0 and at_time>=start_at and at_time<end_at),
    'margin',(select jsonb_build_object('profit',sum(goods-cost),'pricedGoods',sum(goods) filter(where cost is not null),
      'excluded',count(*) filter(where cost is null)) from costs),
    'top',(select coalesce(jsonb_agg(t),'[]') from (select i.snapshot->>'name' as name,sum((i.snapshot->>'quantity')::int) as units
      from sold s join inventory_private.order_items i on i.order_id=s.id group by 1 order by 2 desc,1 limit 10) t))
$$;

revoke all on function public.order_create(jsonb,text),public.order_event(jsonb,text),public.sales_read(jsonb),
  public.customer_interaction(jsonb,text),public.operations_report(date) from public,anon,authenticated;
grant execute on function public.order_create(jsonb,text),public.order_event(jsonb,text),public.sales_read(jsonb),
  public.customer_interaction(jsonb,text),public.operations_report(date) to service_role;
commit;
