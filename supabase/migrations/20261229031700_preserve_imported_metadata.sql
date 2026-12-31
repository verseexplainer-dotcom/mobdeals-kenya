-- Keep imported structured data and stable image references during normal price and stock edits.
begin;
create or replace function public.catalogue_save(items jsonb, operator_email text, media_base text) returns integer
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
      short_description=case when old.description=r->>'description' then short_description else left(r->>'description',240) end,
      long_description=case when old.description=r->>'description' then long_description else r->>'description' end,
      description_html=case when old.description=r->>'description' then description_html end,
      json_ld=json_ld || jsonb_build_object(
        '@type','Product','@context','https://schema.org','sku',r->>'id','name',r->>'name',
        'brand',jsonb_build_object('@type','Brand','name',r->>'brand'),
        'description',case when old.description=r->>'description' then coalesce(json_ld->>'description',short_description)
          else left(r->>'description',240) end,
        'offers',coalesce(json_ld->'offers','{}'::jsonb) || jsonb_build_object(
          '@type','Offer','priceCurrency','KES','price',r->>'priceKes',
          'availability','https://schema.org/'||case when available then 'InStock' else 'OutOfStock' end,
          'itemCondition','https://schema.org/'||case r->>'condition' when 'New' then 'NewCondition'
            when 'Refurbished' then 'RefurbishedCondition' else 'UsedCondition' end)),
      availability=case when available then 'in_stock' else 'out_of_stock' end,
      image_key=coalesce(photo,'admin/draft.webp'),image_url=media_base||coalesce(photo,'admin/draft.webp'),
      is_active=published,is_available=available,stock_status=case when available then 'In stock' else 'Out of stock' end
    where id=pid;
    if r->'images' is distinct from (select coalesce(jsonb_agg(storage_key order by position),'[]'::jsonb)
        from public.product_images where product_id=pid) then
      -- Preserve IDs, dimensions, captions and timestamps for retained images.
      -- Move existing slots clear of positions 1–12 before applying a permutation.
      delete from public.product_images where product_id=pid and not ((r->'images') ? storage_key);
      update public.product_images set position=position+12 where product_id=pid;
      insert into public.product_images(product_id,position,storage_key,image_url,alt_text)
        select pid,ord,key,media_base||key,r->>'name' from jsonb_array_elements_text(r->'images') with ordinality as f(key,ord)
        on conflict (product_id,storage_key) do update set position=excluded.position;
    end if;
    insert into inventory_private.edits(slug,revision,price_kes,in_stock,actor,reason,previous_quantity,quantity,threshold,cost,supplier,state,publish_at)
    values(r->>'slug',coalesce(old.revision,0)+1,(r->>'priceKes')::int,available,operator_email,r->>'reason',
      old.quantity,qty,(r->>'threshold')::int,(r->>'cost')::int,r->>'supplier',r->>'state',scheduled);
    n:=n+1;
  end loop;
  return n;
end $$;

commit;
