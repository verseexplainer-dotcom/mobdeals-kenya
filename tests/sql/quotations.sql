begin;
set local role service_role;
do $$
declare
  identity_key uuid:=gen_random_uuid();
  today date:=(now() at time zone 'Africa/Nairobi')::date;
  d jsonb:=jsonb_build_object('id',identity_key,'revision',0,'issued',today,'validUntil',today+7) ||
    '{"status":"draft","customer":{"name":"Test"},"items":[{"name":"Test laptop","quantity":2,"unitPrice":100}],"total":200}';
  q jsonb;
begin
  perform public.quote_write(d,'owner');
  q:=public.quote_read(jsonb_build_object('id',identity_key));
  assert q->>'number' ~ '^MD-QT-[0-9]{4}-[0-9]{4,}$';
  assert q->'items'->0->>'unitPrice'='100';
  perform public.quote_write(d||'{"revision":1,"status":"sent","total":0}','owner');
  begin
    perform public.quote_write(d||'{"revision":2,"total":0}','owner');
    raise exception 'Issued quote was editable';
  exception when sqlstate 'PT409' then null; end;
  perform public.quote_write(d||'{"revision":2,"status":"accepted"}','owner');
  q:=public.quote_read(jsonb_build_object('id',identity_key));
  assert q->>'total'='200' and q->>'status'='accepted' and jsonb_array_length(q->'history')=3;
  assert not has_function_privilege('anon','public.quote_read(jsonb)','EXECUTE');
  assert not has_function_privilege('authenticated','public.quote_write(jsonb,text)','EXECUTE');
end $$;
rollback;
