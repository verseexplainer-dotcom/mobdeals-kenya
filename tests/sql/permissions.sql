begin;
set local role service_role;
do $$
declare member text:='test-staff@example.test'; owner_email text:='owner@example.test';
begin
  assert public.staff_access(member,'code') is null;
  perform public.staff_change(member,0,'content',owner_email);
  assert public.staff_access(member,'contentSave')='content';
  assert public.staff_access(member,'write') is null;
  assert public.staff_access(member,'staffChange') is null;
  assert public.staff_access(member,'quoteRead') is null;
  perform public.staff_change(member,1,'sales',owner_email);
  assert public.staff_access(member,'quoteRead')='sales';
  assert public.staff_access(member,'report') is null;
  assert public.staff_access(member,'product') is null;
  assert public.sales_products('')::text !~ 'cost|supplier|quantity';
  perform public.staff_change(member,2,'inventory',owner_email);
  assert public.staff_access(member,'write')='inventory';
  assert public.staff_access(member,'orderCreate') is null;
  perform public.staff_change(member,3,'revoked',owner_email);
  assert public.staff_access(member,'list') is null;
  assert public.staff_access(member,'verify') is null;
  assert jsonb_array_length(public.admin_activity(0))>=4;
  assert not has_function_privilege('authenticated','public.staff_change(text,int,text,text)','execute');
  assert not has_function_privilege('anon','public.admin_activity(int)','execute');
end $$;
rollback;
