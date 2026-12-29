begin;
set local role service_role;
do $$
declare
  today date:=(now() at time zone 'Africa/Nairobi')::date;
  month_start date:=date_trunc('month',today)::date;
  q uuid:=gen_random_uuid();
  oid uuid:=gen_random_uuid();
  manual uuid:=gen_random_uuid();
  payload jsonb:=jsonb_build_object('id',q,'revision',0,'issued',today,'validUntil',today+7)||
    '{"status":"draft","customer":{"name":"Test"},"items":[{"name":"Laptop","quantity":2,"unitPrice":100}],"total":200,"subtotal":200,"discount":0,"lineDiscounts":0}';
  request jsonb:=jsonb_build_object('id',oid,'quoteId',q,'quoteRevision',3,'method','pickup','address','','notes','');
  result jsonb;
  opening jsonb:=public.operations_report(month_start);
  delta jsonb:=jsonb_build_object('id',oid,'reason','Offline payment');
begin
  perform public.quote_write(payload,'owner');
  perform public.quote_write(payload||'{"revision":1,"status":"sent"}','owner');
  perform public.quote_write(payload||'{"revision":2,"status":"accepted"}','owner');
  perform public.order_create(request,'owner');
  assert public.quote_read(jsonb_build_object('id',q))->>'status'='converted';
  begin
    perform public.order_create(request||jsonb_build_object('id',gen_random_uuid()),'owner');
    raise exception 'Duplicate conversion';
  exception when sqlstate 'PT409' then null; end;
  perform public.order_event(delta||'{"event":"confirmed","revision":1}','owner');
  perform public.order_event(delta||'{"event":"receipt","revision":2,"amount":120}','owner');
  begin
    perform public.order_event(delta||'{"event":"receipt","revision":3,"amount":81}','owner');
    raise exception 'Overpayment';
  exception when invalid_parameter_value then null; end;
  begin
    perform public.order_event(delta||'{"event":"cancelled","revision":3}','owner');
    raise exception 'Cancel without refund';
  exception when invalid_parameter_value then null; end;
  result:=public.sales_read(jsonb_build_object('id',oid));
  assert result->>'payment'='partial' and result->'items'->0->>'unitPrice'='100';
  result:=public.operations_report(month_start);
  assert (result->'orders'->>'value')::int=coalesce((opening->'orders'->>'value')::int,0)+200;
  assert (result->'cash'->>'net')::int=coalesce((opening->'cash'->>'net')::int,0)+120;
  assert (result->'margin'->>'excluded')::int=(opening->'margin'->>'excluded')::int+1;
  perform public.order_event(delta||'{"event":"refund","revision":3,"amount":120}','owner');
  perform public.order_event(delta||'{"event":"cancelled","revision":4}','owner');
  result:=public.operations_report(month_start);
  assert coalesce((result->'cash'->>'net')::int,0)=coalesce((opening->'cash'->>'net')::int,0);
  assert result->'orders'=opening->'orders';
  perform public.order_create(jsonb_build_object('id',manual,'manual',payload,'method','delivery','address','Nairobi','notes',''),'owner');
  assert public.sales_read(jsonb_build_object('id',manual))->>'method'='delivery';
  assert not has_function_privilege('anon','public.order_create(jsonb,text)','execute');
  assert not has_function_privilege('authenticated','public.sales_read(jsonb)','execute');
end $$;
rollback;
