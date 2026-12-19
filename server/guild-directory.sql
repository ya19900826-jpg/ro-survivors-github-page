-- Apply after guild-research.sql. Older guilds did not record a founding date.
begin;
set local lock_timeout='3s';

alter table ro_guard.guilds add column if not exists created_at timestamptz;
update ro_guard.guilds g set created_at=coalesce(
  (select min(m.joined_at) from ro_guard.guild_members m where m.guild_id=g.id),
  statement_timestamp()
) where g.created_at is null;
alter table ro_guard.guilds alter column created_at set default clock_timestamp(),
  alter column created_at set not null;
create index if not exists guilds_by_level on ro_guard.guilds(level desc,created_at desc,id);
create index if not exists guilds_by_creation on ro_guard.guilds(created_at desc,id);

-- Keep discovery out of the periodic account snapshot. Only read public
-- artwork and count occupied seats for the requested page.
create or replace function public.ro_guild_directory(p_sort text default 'level',p_page integer default 1)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  actor uuid:=ro_guard.guild_actor();
  page_size constant integer:=5;
  result jsonb;
begin
  if not exists(select from public.ro_player_profiles where owner_id=actor) then
    raise insufficient_privilege;
  end if;
  if p_sort is null or p_sort not in ('level','newest') or p_page is null or p_page<1 then
    raise exception 'invalid_filter' using errcode='22023';
  end if;
  with bounds as (
    select greatest(1,(count(*)+page_size-1)/page_size) as pages from ro_guard.guilds
  ), batch as (
    select id,created_at,case when p_sort='level' then level end as sort_level
    from ro_guard.guilds order by sort_level desc,created_at desc,id limit page_size
    offset (select (least(p_page,pages)-1)*page_size from bounds)
  )
  select jsonb_build_object('page',least(p_page,pages),'pages',pages,
    'items',coalesce((select jsonb_agg(jsonb_build_object(
      'name',g.name,'level',g.level,'emblem',g.emblem,
      'pixels',case when g.level>=2 then g.pixels end,
      'capacity',benefits.capacity,
      'member_count',(select count(*) from ro_guard.guild_members m where m.guild_id=g.id)
    ) order by b.sort_level desc,b.created_at desc,b.id)
    from batch b join ro_guard.guilds g on g.id=b.id
      join ro_guard.guild_benefits benefits on benefits.id=g.id),'[]'::jsonb))
    into result from bounds;
  return result;
end;
$$;
revoke all on function public.ro_guild_directory(text,integer) from public,anon,authenticated;
grant execute on function public.ro_guild_directory(text,integer) to authenticated;
notify pgrst,'reload schema';
commit;
