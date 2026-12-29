-- Requires the catalogue access correction and inventory_edits. No changes to imported rows.
begin;
create sequence inventory_private.admin_source start -1 increment -1 maxvalue -1;
grant usage on sequence inventory_private.admin_source to service_role;
create unique index products_sku_folded on public.products (lower(sku)) where sku is not null;
alter table inventory_private.edits
  add column actor text,
  add column reason text,
  add column previous_quantity integer,
  add column quantity integer check (quantity >= 0),
  add column threshold integer check (threshold >= 0),
  add column cost integer check (cost >= 0),
  add column supplier text,
  add column state text check (state in ('draft','scheduled','published','archived')),
  add column publish_at timestamptz;
create table inventory_private.brands (name text primary key check(length(name) between 1 and 80));
alter table inventory_private.brands enable row level security;
revoke all on inventory_private.brands from public, anon, authenticated;
grant select,insert on inventory_private.brands to service_role;
insert into inventory_private.brands select distinct brand from public.products where brand <> '';

create view inventory_private.catalogue with (security_invoker=true) as
select p.id as uuid, p.slug, p.sku as id, p.product_name as name, p.brand, p.category, p.condition,
  regexp_replace(p.long_description, '<[^>]*>', ' ', 'g') as description, p.short_specs as specs, p.warranty, p.featured,
  p.seo_title as "seoTitle", p.meta_description as "seoDescription",
  coalesce(e.price_kes,p.price_kes) as "priceKes", p.compare_at_price as "compareAtKes",
  coalesce(e.in_stock,p.is_available) as "inStock", coalesce(e.revision,0) as revision,
  e.edited_at as updated, e.quantity,e.threshold,e.cost,e.supplier,e.publish_at as "publishAt",
  coalesce(e.state,case when p.is_active and p.is_available then 'published' else 'archived' end) as state,
  e.state is not null as managed,
  case when e.state='scheduled' then e.publish_at<=now()
    when e.state is not null then e.state='published' else p.is_active and p.is_available end as visible,
  p.image_url as image
from public.products p left join lateral (
  select * from inventory_private.edits where slug=p.slug order by revision desc limit 1
) e on true;
grant select on inventory_private.catalogue to service_role;

-- Return the difference from the bundled catalogue. Never serialize a private row here.
create function public.catalogue_changes(item text default null) returns jsonb
language sql stable security invoker set search_path='' as $$
  select coalesce(jsonb_agg(jsonb_build_object('slug',c.slug,'visible',c.visible,
    'priceKes',c."priceKes",'inStock',c."inStock",'revision',c.revision,'updated',c.updated,
    'detail',case when c.visible and c.managed then jsonb_build_object(
      'id',c.id,'name',c.name,'category',c.category,'brand',c.brand,'condition',c.condition,
      'warranty',c.warranty,'featured',c.featured,'compareAtKes',c."compareAtKes",
      'specs',c.specs,'image',c.image) end) ||
    case when item is not null and c.visible and c.managed then jsonb_build_object(
      'description',c.description,'seoTitle',c."seoTitle",'seoDescription',c."seoDescription",
      'images',(select jsonb_agg(i.image_url order by position) from public.product_images i where i.product_id=c.uuid))
    else '{}'::jsonb end),'[]'::jsonb)
  from inventory_private.catalogue c where c.revision>0 and (item is null or c.slug=item)
$$;

create function public.catalogue_admin(params jsonb) returns jsonb
language plpgsql stable security invoker set search_path='' as $$
declare result jsonb;
begin
  if params ? 'slug' then
    select to_jsonb(c) || jsonb_build_object(
      'images',coalesce((select jsonb_agg(i.storage_key order by position) from public.product_images i where i.product_id=c.uuid),'[]'),
      'history',coalesce((select jsonb_agg(h) from (
        select revision,price_kes,in_stock,previous_quantity,quantity,quantity-previous_quantity as delta,actor,reason,edited_at
        from inventory_private.edits where slug=c.slug order by revision desc limit 50) h),'[]'))
      into result from inventory_private.catalogue c where c.slug=params->>'slug';
    return result;
  end if;
  with matches as materialized (
    select slug,id,name,category,brand,condition,"priceKes","inStock",revision,updated,quantity,threshold,state,visible,
      substring(specs from 'Display: ([^|;]+)') as display
    from inventory_private.catalogue c where
      (coalesce(params->>'category','')='' or category=params->>'category') and
      (coalesce(params->>'state','')='' or state=params->>'state') and
      not exists(select 1 from regexp_split_to_table(lower(trim(coalesce(params->>'q',''))),'\s+') t
        where strpos(lower(concat_ws(' ',name,id,slug,brand,category,condition,specs)),t)=0)
  ), filtered as (
    select * from matches where case params->>'stock' when 'in' then "inStock" when 'out' then not "inStock"
      when 'low' then quantity between 1 and threshold else true end
  ), page as (
    select * from filtered order by case when params->>'sort'='recent' then updated end desc nulls last,name,slug
    limit 20 offset greatest(0,(params->>'offset')::int)
  )
  select jsonb_build_object('products',coalesce((select jsonb_agg(page) from page),'[]'),
    'total',(select count(*) from filtered),'counts',jsonb_build_object('all',count(*),'in',count(*) filter(where "inStock"),
    'out',count(*) filter(where not "inStock"),'low',count(*) filter(where quantity between 1 and threshold)),
    'brands',(select jsonb_agg(name order by name) from inventory_private.brands),
    'categories',(select jsonb_agg(slug order by sort_order,slug) from public.product_categories where is_active))
    into result from matches;
  return result;
end $$;

create function public.catalogue_label(kind text, label_text text, category_slug text) returns boolean
language plpgsql security invoker set search_path='' as $$
begin
  if kind='brand' then insert into inventory_private.brands values(label_text);
  elsif kind='category' and category_slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$' then
    insert into public.product_categories(slug,label,description,seo_title,seo_description)
      values(category_slug,label_text,label_text,label_text,label_text);
  else raise invalid_parameter_value; end if;
  return true;
end $$;

-- Lock existing products in stable order. A conflict aborts the whole import.
create function public.catalogue_save(items jsonb, operator_email text, media_base text) returns integer
language plpgsql security invoker set search_path='' as $$
declare
  r jsonb; old inventory_private.catalogue%rowtype; pid uuid; photo text; qty int;
  available boolean; published boolean; scheduled timestamptz; n int := 0;
begin
  if jsonb_array_length(items) not between 1 and 50 or nullif(operator_email,'') is null then raise invalid_parameter_value; end if;
  for r in select value from jsonb_array_elements(items) order by value->>'slug' loop
    perform 1 from public.products where slug=r->>'slug' for update;
    select * into old from inventory_private.catalogue where slug=r->>'slug';
    if coalesce(old.revision,-1) is distinct from (r->>'revision')::int then raise sqlstate 'PT409'; end if;
    qty := (r->>'quantity')::int;
    if old.quantity is not null and qty is null then raise invalid_parameter_value; end if;
    available := coalesce(qty>0,(r->>'inStock')::boolean);
    published := r->>'state'='published';
    scheduled := case when r->>'state'='scheduled' then (r->>'publishAt')::timestamptz end;
    photo := r->'images'->>0;
    if (r->>'state'='scheduled' and scheduled is null) or
      ((published or scheduled is not null) and photo is null) or nullif(trim(r->>'reason'),'') is null or
      not exists(select 1 from public.product_categories where slug=r->>'category' and is_active)
      then raise invalid_parameter_value; end if;
    insert into inventory_private.brands values(r->>'brand') on conflict do nothing;
    if old.uuid is null then
      insert into public.products(source_row,source_kind,slug,sku,product_name,brand,category,condition,price_kes,
        seo_title,short_description,long_description,json_ld,image_key,image_url,is_active,is_available)
      values(nextval('inventory_private.admin_source'),'admin',r->>'slug',r->>'id',r->>'name',r->>'brand',
        r->>'category',r->>'condition',(r->>'priceKes')::int,'','','','{}',coalesce(photo,'admin/draft.webp'),
        media_base||coalesce(photo,'admin/draft.webp'),false,false) returning id into pid;
    else pid:=old.uuid; end if;
    update public.products set sku=r->>'id',product_name=r->>'name',title=r->>'name',brand=r->>'brand',
      category=r->>'category',condition=r->>'condition',price_kes=(r->>'priceKes')::int,
      compare_at_price=(r->>'compareAtKes')::int,short_specs=r->>'specs',warranty=r->>'warranty',
      featured=(r->>'featured')::boolean,seo_title=r->>'seoTitle',meta_description=r->>'seoDescription',
      short_description=left(r->>'description',240),long_description=case when old.description=r->>'description' then long_description else r->>'description' end,
      description_html=case when old.description=r->>'description' then description_html end,
      json_ld='{}',image_key=coalesce(photo,'admin/draft.webp'),image_url=media_base||coalesce(photo,'admin/draft.webp'),
      is_active=published,is_available=available,stock_status=case when available then 'In stock' else 'Out of stock' end
    where id=pid;
    delete from public.product_images where product_id=pid;
    insert into public.product_images(product_id,position,storage_key,image_url,alt_text)
      select pid,ord,key,media_base||key,r->>'name' from jsonb_array_elements_text(r->'images') with ordinality as f(key,ord);
    insert into inventory_private.edits(slug,revision,price_kes,in_stock,actor,reason,previous_quantity,quantity,threshold,cost,supplier,state,publish_at)
    values(r->>'slug',coalesce(old.revision,0)+1,(r->>'priceKes')::int,available,operator_email,r->>'reason',
      old.quantity,qty,(r->>'threshold')::int,(r->>'cost')::int,r->>'supplier',r->>'state',scheduled);
    n:=n+1;
  end loop;
  return n;
end $$;

-- Old admin versions must never append a partial revision to a managed product.
create or replace function public.inventory_save(item_slug text, expected_revision integer, amount integer, available boolean)
returns integer language sql volatile security invoker set search_path='' as $$
  insert into inventory_private.edits (slug, revision, price_kes, in_stock)
    select item_slug, expected_revision + 1, amount, available
    where expected_revision = coalesce((select max(e.revision) from inventory_private.edits e where e.slug=item_slug),0)
      and not exists(select 1 from inventory_private.edits e where e.slug=item_slug and e.state is not null)
    on conflict do nothing returning revision
$$;
revoke all on function public.catalogue_changes(text), public.catalogue_admin(jsonb),
  public.catalogue_label(text,text,text), public.catalogue_save(jsonb,text,text) from public,anon,authenticated;
grant execute on function public.catalogue_changes(text), public.catalogue_admin(jsonb),
  public.catalogue_label(text,text,text), public.catalogue_save(jsonb,text,text) to service_role;
create function public.catalogue_check(items jsonb) returns jsonb
language sql stable security invoker set search_path='' as $$
  select coalesce(jsonb_agg(jsonb_build_object('row',ord,'message',issue)),'[]')
  from (select ord,case
    when exists(select 1 from public.products where lower(sku)=lower(r->>'id') or slug=r->>'slug') then 'SKU or slug already exists'
    when not exists(select 1 from public.product_categories where slug=r->>'category' and is_active) then 'Unknown category'
    end as issue from jsonb_array_elements(items) with ordinality as f(r,ord)) errors where issue is not null
$$;
revoke all on function public.catalogue_check(jsonb) from public,anon,authenticated;
grant execute on function public.catalogue_check(jsonb) to service_role;
commit;
