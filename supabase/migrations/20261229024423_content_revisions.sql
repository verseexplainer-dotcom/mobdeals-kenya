begin;
create table inventory_private.content_revisions (
  slug text not null check(slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  revision int not null check(revision>0),
  audience text not null check(audience in ('shop','marketing','both')),
  status text not null check(status in ('draft','scheduled','published','archived')),
  starts_at timestamptz,
  ends_at timestamptz,
  block jsonb not null,
  actor text not null,
  saved_at timestamptz not null default now(),
  primary key(slug,revision),
  check(status<>'scheduled' or starts_at is not null),
  check(ends_at is null or starts_at is null or ends_at>starts_at)
);
alter table inventory_private.content_revisions enable row level security;
revoke all on inventory_private.content_revisions from public,anon,authenticated,service_role;
grant select,insert on inventory_private.content_revisions to service_role;

create function public.content_save(doc jsonb,editor text) returns int
language plpgsql security invoker set search_path='' as $$
declare next_rev int;
begin
  insert into inventory_private.content_revisions(slug,revision,audience,status,starts_at,ends_at,block,actor)
    select doc->>'slug',(doc->>'revision')::int+1,doc->>'audience',doc->>'status',
      case when doc->>'status'='scheduled' then (doc->>'startsAt')::timestamptz end,
      (doc->>'endsAt')::timestamptz,doc->'block',editor
    where (doc->>'revision')::int=coalesce((select max(revision) from inventory_private.content_revisions where slug=doc->>'slug'),0)
    on conflict do nothing returning revision into next_rev;
  if next_rev is null then raise sqlstate 'PT409'; end if;
  return next_rev;
end $$;

create function public.content_history(params jsonb) returns jsonb
language sql stable security invoker set search_path='' as $$
  with revisions as (
    select *,row_number() over(partition by slug order by revision desc) as rank
    from inventory_private.content_revisions where params->>'slug' is null or slug=params->>'slug'
  )
  select coalesce(jsonb_agg(r),'[]') from (
    select slug,revision,audience,status,starts_at as "startsAt",ends_at as "endsAt",block,actor,saved_at as "savedAt"
    from revisions where rank=1 or params->>'slug' is not null
    order by saved_at desc,slug,revision desc limit 20 offset greatest(0,(params->>'offset')::int)
  ) r
$$;

-- Drafts do not replace an active publication. A new schedule supersedes older
-- pending schedules. Archival and expiry cannot resurrect an older publication.
create function public.content_live(site text, item text default null) returns jsonb
language sql stable security invoker set search_path='' as $$
  with history as (
    select *,row_number() over(partition by slug order by revision desc) as rank
    from inventory_private.content_revisions where status<>'draft' and (item is null or slug=item)
  ), live as (
    select distinct on (slug) * from history
    where status<>'scheduled' or (starts_at<=now() and not exists(
      select 1 from history newer where newer.slug=history.slug and newer.revision>history.revision
        and newer.saved_at<history.starts_at))
    order by slug,revision desc
  )
  select coalesce(jsonb_agg(card),'[]') from (
    select slug,block->>'kind' as kind,block->>'title' as title,block->>'image' as image,
      block->>'link' as link,block->>'cta' as cta,
      case when item is null and block->>'kind' in ('article','page') then left(block->>'body',180) else block->>'body' end as body,
      block->>'seoTitle' as "seoTitle",block->>'description' as description
    from live where status<>'archived' and audience in (site,'both') and (ends_at is null or ends_at>now())
    order by (block->>'priority')::int,saved_at desc,slug limit 12
  ) card
$$;
revoke all on function public.content_save(jsonb,text),public.content_history(jsonb),public.content_live(text,text) from public,anon,authenticated;
grant execute on function public.content_save(jsonb,text),public.content_history(jsonb),public.content_live(text,text) to service_role;
commit;
