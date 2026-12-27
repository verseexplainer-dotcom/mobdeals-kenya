-- One small rolling ledger shared by chat and transactional mail. No message content or raw identifiers.
begin;
create schema if not exists assistant_private;
revoke all on schema assistant_private from public, anon, authenticated;
grant usage on schema assistant_private to service_role;

create table assistant_private.usage (
  at_time timestamptz not null default clock_timestamp(),
  kind text not null,
  network text not null,
  subject text not null,
  gemini boolean not null
);
alter table assistant_private.usage enable row level security;
revoke all on assistant_private.usage from public, anon, authenticated;
grant select, insert, delete on assistant_private.usage to service_role;

create function public.reserve_shop_usage(operation text, network_hash text, subject_hash text)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  t timestamptz;
  turns integer;
  network_count integer;
  total integer;
  recent integer;
  mail_count integer;
  last_mail timestamptz;
  use_gemini boolean;
  permitted boolean;
begin
  if operation not in ('chat','code','verify','order') or
    network_hash !~ '^[a-f0-9]{64}$' or subject_hash !~ '^[a-f0-9]{64}$' then
    raise exception 'Invalid reservation';
  end if;
  -- Serialize the short check/insert across isolates, including simultaneous first requests.
  perform pg_catalog.pg_advisory_xact_lock(238174123);
  t := clock_timestamp();
  delete from assistant_private.usage where at_time <= t - interval '24 hours';
  select count(*) filter (where kind = operation and subject = subject_hash
             and (operation = 'chat' or at_time > t - interval '1 hour')),
         count(*) filter (where kind = operation and network = network_hash and at_time > t - interval '10 minutes'),
         count(*) filter (where kind = operation),
         count(*) filter (where kind = operation and subject = subject_hash and at_time > t - interval '1 minute'),
         count(*) filter (where kind in ('code','order')),
         max(at_time) filter (where kind in ('code','order')),
         operation = 'chat' and count(*) filter (where gemini) < 16
           and count(*) filter (where gemini and at_time > t - interval '1 minute') < 3
    into turns, network_count, total, recent, mail_count, last_mail, use_gemini
    from assistant_private.usage;
  permitted := case operation
    when 'chat' then turns < 8 and network_count < 16 and total < 60
    when 'verify' then turns < 8 and network_count < 24 and total < 400
    when 'code' then recent = 0 and turns < 4 and network_count < 8 and total < 60
    when 'order' then turns < 6 and network_count < 15
  end;
  if operation in ('code','order') then
    permitted := permitted and mail_count < 80 and (last_mail is null or last_mail <= t - interval '1 second');
  end if;
  if permitted then
    insert into assistant_private.usage(at_time,kind,network,subject,gemini)
      values(t,operation,network_hash,subject_hash,use_gemini);
    turns := turns + 1;
  end if;
  return jsonb_build_object('allowed',permitted,'turns',turns,'gemini',use_gemini);
end;
$$;
revoke all on function public.reserve_shop_usage(text,text,text) from public, anon, authenticated;
grant execute on function public.reserve_shop_usage(text,text,text) to service_role;
commit;
