-- Run only on a disposable, migrated test database.
begin;
set local role service_role;
do $$
declare
  media text := 'https://test.supabase.co/storage/v1/object/public/product-images/';
  item jsonb := '{"slug":"demo-device","id":"TEST-1","revision":-1,"name":"Demo device","brand":"Test","category":"laptops",
    "condition":"New","state":"draft","inStock":true,"priceKes":34000,"quantity":10,"cost":17000,"supplier":"Private",
    "featured":false,"reason":"Opening count","threshold":8,"seoTitle":"Device","description":"Description","images":[]}';
  result jsonb; first_image uuid;
begin
  perform public.catalogue_save(jsonb_build_array(item),'owner@example.test',media);
  assert (public.catalogue_changes('demo-device')->0->>'visible')::boolean=false;
  assert public.catalogue_changes('demo-device')->0->>'detail' is null;
  assert jsonb_array_length(public.catalogue_check(jsonb_build_array(item)))=1;
  item:=item||'{"revision":1,"quantity":7,"state":"published","reason":"Pickup","images":["admin/b.webp","admin/a.webp"]}';
  perform public.catalogue_save(jsonb_build_array(item),'owner@example.test',media);
  result:=public.catalogue_admin('{"slug":"demo-device"}');
  assert result->'history'->0->>'delta'='-3' and result->'history'->0->>'actor'='owner@example.test';
  assert public.catalogue_admin('{"stock":"low","q":"TEST-1 demo"}')->>'total'='1';
  result:=public.catalogue_changes('demo-device')->0;
  assert result->'detail'->>'image'=media||'admin/b.webp';
  assert result->'images'->>1=media||'admin/a.webp';
  assert result::text !~ 'supplier|quantity|cost|Private|owner@';
  assert public.inventory_save('demo-device',2,999,true) is null;
  begin
    perform public.catalogue_save(jsonb_build_array(item||'{"slug":"aaa","id":"TEST-2","revision":-1}',item),'test',media);
    raise exception 'Stale revision accepted';
  exception when sqlstate 'PT409' then null; end;
  assert not exists(select 1 from public.products where slug='aaa');
  begin
    perform public.catalogue_save(jsonb_build_array(item||'{"slug":"other","id":"test-1","revision":-1}'),'test',media);
    raise exception 'Duplicate SKU accepted';
  exception when unique_violation then null; end;
  perform public.catalogue_save(jsonb_build_array(item||'{"revision":2,"state":"scheduled","publishAt":"2099-01-01T00:00:00Z"}'),'test',media);
  assert public.catalogue_changes('demo-device')->0->>'visible'='false';
  perform public.catalogue_save(jsonb_build_array(item||'{"revision":3,"state":"archived"}'),'test',media);
  assert public.catalogue_changes('demo-device')->0->>'visible'='false';
  select id into first_image from public.product_images where product_id=(select id from public.products where slug='demo-device') and storage_key='admin/b.webp';
  update public.products set json_ld='{"model":"Original","offers":{"seller":{"name":"MobDeals"}}}',
    short_description='Original summary' where slug='demo-device';
  perform public.catalogue_save(jsonb_build_array(item||'{"revision":4,"priceKes":39000,"images":["admin/a.webp","admin/b.webp"]}'),'test',media);
  assert (select position=2 from public.product_images where id=first_image);
  assert (select json_ld->>'model'='Original' and json_ld#>>'{offers,seller,name}'='MobDeals'
    and json_ld#>>'{offers,price}'='39000' and short_description='Original summary' from public.products where slug='demo-device');
  perform public.catalogue_save(jsonb_build_array(item||'{"revision":5,"state":"archived","images":["admin/a.webp","admin/b.webp"]}'),'test',media);
  assert (select position=2 from public.product_images where id=first_image);
  assert not has_function_privilege('anon','public.catalogue_admin(jsonb)','EXECUTE');
  assert not has_function_privilege('authenticated','public.catalogue_save(jsonb,text,text)','EXECUTE');
end $$;
set local role anon;
do $$ begin
  assert not exists(select 1 from public.products where slug='demo-device');
end $$;
rollback;
