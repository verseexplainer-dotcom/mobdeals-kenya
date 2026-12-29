begin;
set local role service_role;
do $$
declare d jsonb:='{"slug":"test-content","revision":0,"status":"published","audience":"shop","block":{"title":"Welcome","body":"Shop","kind":"banner","priority":1}}';
begin
  assert public.content_save(d,'owner')=1;
  assert public.content_live('shop','test-content')->0->>'title'='Welcome';
  assert public.content_live('marketing','test-content')='[]'::jsonb;
  perform public.content_save(d||'{"revision":1,"status":"draft","block":{"title":"Hidden"}}','owner');
  assert public.content_live('shop','test-content')->0->>'title'='Welcome';
  perform public.content_save(d||'{"revision":2,"status":"scheduled","startsAt":"2099-01-01T00:00:00Z"}','owner');
  assert public.content_live('shop','test-content')->0->>'title'='Welcome';
  perform public.content_save(d||'{"revision":3,"status":"archived"}','owner');
  assert public.content_live('shop','test-content')='[]'::jsonb;
  assert jsonb_array_length(public.content_history('{"slug":"test-content"}'))=4;
  begin
    perform public.content_save(d,'owner');
    raise exception 'Stale CMS update accepted';
  exception when sqlstate 'PT409' then null; end;
  assert not has_function_privilege('authenticated','public.content_save(jsonb,text)','execute');
end $$;
rollback;
