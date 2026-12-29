begin;
set local role service_role;
do $$
declare
  k uuid:=gen_random_uuid();
  a text:='test@example.test';
  c jsonb:='{"name":"Example","type":"Company"}';
  d jsonb:='{"days":21,"vatBps":null}';
begin
  perform public.staff_change(a,0,'sales','owner@example.test');
  assert public.staff_access(a,'customerSave')='sales';
  assert public.staff_access(a,'settingsRead')='sales';
  assert public.staff_access(a,'settingsSave') is null;
  assert public.customer_save(k,c,null,a)=k;
  assert public.customer_save(k,c||'{"phone":"000"}',c,a)=k;
  begin
    perform public.customer_save(k,c,c,a);
    raise exception 'stale customer change accepted';
  exception when sqlstate 'PT409' then null; end;
  assert (select count(*) from inventory_private.directory_events where customer_id=k)=2;
  assert public.document_settings()='{"revision":0}'::jsonb;
  assert public.settings_save(0,d,'owner@example.test')=1;
  assert public.document_settings()->>'days'='21';
  begin
    perform public.settings_save(0,d,'owner@example.test');
    raise exception 'stale settings accepted';
  exception when sqlstate 'PT409' then null; end;
  assert not has_function_privilege('authenticated','public.settings_save(integer,jsonb,text)','execute');
  assert not has_function_privilege('anon','public.customer_save(uuid,jsonb,jsonb,text)','execute');
end $$;
rollback;
