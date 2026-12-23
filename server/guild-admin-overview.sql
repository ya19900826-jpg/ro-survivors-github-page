-- Apply once after guild-war-admin.sql, guild-war-merit.sql, guild-directory.sql,
-- guild-last-online.sql and guild-research.sql. Read-only guild overview for the
-- admin site. It reuses the guild war admin list; no rank or reviewer role grants it.
begin;
set local lock_timeout='3s';

create function ro_guard.guild_overview_admin() returns void
language plpgsql security definer set search_path='' as $$
declare actor uuid:=public.ro_cloud_actor();
begin
  perform from ro_guard.guild_war_admins where owner_id=actor;
  if not found then raise exception 'war_admin_required' using errcode='42501'; end if;
end;
$$;
revoke all on function ro_guard.guild_overview_admin() from public,anon,authenticated;

create function public.ro_guild_admin_list(p_search text default '',p_sort text default 'level',p_page integer default 1)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  term text:=lower(btrim(coalesce(p_search,'')));
  result jsonb;
begin
  perform ro_guard.guild_overview_admin();
  if char_length(term)>32 or p_sort is null or p_sort not in ('level','merit','members','newest')
     or p_page is null or p_page<1 then
    raise exception 'invalid_filter' using errcode='22023';
  end if;
  with filtered as (
    select g.id,g.level,g.xp,g.merit_total,g.created_at,
      (select count(*) from ro_guard.guild_members m where m.guild_id=g.id) as member_count
    from ro_guard.guilds g where strpos(lower(g.name),term)>0
  ), bounds as (
    select count(*) as total,least(p_page,greatest(1,(count(*)+19)/20)) as page from filtered
  ), batch as (
    select id,member_count,row_number() over (order by
      case when p_sort='level' then level end desc,
      case when p_sort='level' then xp end desc,
      case when p_sort='merit' then merit_total end desc,
      case when p_sort='members' then member_count end desc,
      created_at desc,id) as pos
    from filtered order by pos limit 20 offset (select (page-1)*20 from bounds)
  )
  select jsonb_build_object('page',b.page,'total',b.total,'page_size',20,
    'guilds',(select count(*) from ro_guard.guilds),
    'members',(select count(*) from ro_guard.guild_members),
    'items',coalesce((select jsonb_agg(jsonb_build_object(
      'id',g.id,'name',g.name,'emblem',g.emblem,'pixels',case when g.level>=2 then g.pixels end,
      'level',g.level,'merit_total',g.merit_total,
      'member_count',x.member_count,'capacity',benefits.capacity,
      'leader',coalesce(player.display_name,player.handle)
    ) order by x.pos) from batch x
      join ro_guard.guilds g on g.id=x.id
      join ro_guard.guild_benefits benefits on benefits.id=x.id
      left join ro_guard.guild_members m on m.guild_id=x.id and m.rank=0
      left join public.ro_player_profiles player on player.owner_id=m.owner_id),'[]'::jsonb)
  ) into result from bounds b;
  return result;
end;
$$;

-- Null when the guild was dissolved after the list was drawn.
create function public.ro_guild_admin_detail(p_guild uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare result jsonb;
begin
  perform ro_guard.guild_overview_admin();
  select jsonb_build_object(
    'id',g.id,'name',g.name,'emblem',g.emblem,'pixels',case when g.level>=2 then g.pixels end,
    'level',g.level,'xp',g.xp,'thresholds',to_jsonb(ro_guard.guild_xp_thresholds()),
    'merit_total',g.merit_total,'merit_available',g.merit_available,
    'capacity',benefits.capacity,'created_at',g.created_at,
    'members',coalesce((select jsonb_agg(jsonb_build_object(
      'name',coalesce(p.display_name,p.handle),'handle',p.handle,'character',last.name,
      'rank',m.rank,'title',r.title,'joined_at',m.joined_at,
      'online',coalesce(l.expires_at>statement_timestamp(),false),
      'last_online_at',case when l.expires_at>statement_timestamp() then null
        else date_trunc('minute',coalesce(l.expires_at,m.last_online_at)) end
    ) order by m.rank,m.joined_at,m.member_id)
    from ro_guard.guild_members m
    join ro_guard.guild_roles r on r.guild_id=m.guild_id and r.rank=m.rank
    join public.ro_player_profiles p on p.owner_id=m.owner_id
    left join ro_guard.last_played_character last on last.owner_id=m.owner_id
    left join public.ro_cloud_leases l on l.owner_id=m.owner_id
    where m.guild_id=g.id),'[]'::jsonb)
  ) into result
  from ro_guard.guilds g join ro_guard.guild_benefits benefits on benefits.id=g.id
  where g.id=p_guild;
  return result;
end;
$$;

revoke all on function public.ro_guild_admin_list(text,text,integer),public.ro_guild_admin_detail(uuid)
  from public,anon,authenticated;
grant execute on function public.ro_guild_admin_list(text,text,integer),public.ro_guild_admin_detail(uuid)
  to authenticated;
notify pgrst,'reload schema';
commit;
