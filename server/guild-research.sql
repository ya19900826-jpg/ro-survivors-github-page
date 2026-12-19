-- Apply once after guild-level-curve.sql and chat-history.sql.
begin;
set local lock_timeout='3s';
do $$
begin
  if to_regprocedure('ro_guard.guild_xp_thresholds()') is null then
    raise exception 'Apply guild-level-curve.sql before guild-research.sql.';
  end if;
end;
$$;

alter table ro_guard.guild_roles add column cast_skill boolean not null default false;
alter table ro_guard.guilds
  add column research text[] not null default '{}',
  add constraint guild_research_budget check (cardinality(research)<=greatest(level-2,0)),
  add constraint guild_research_skills check (
    research <@ array['expand','recall','guardian','crystal_hp','crystal_regen'] and
    cardinality(array_positions(research,'recall'))<=1 and
    cardinality(array_positions(research,'guardian'))<=1 and
    cardinality(array_positions(research,'crystal_hp'))<=1 and
    cardinality(array_positions(research,'crystal_regen'))<=1);

-- Staged rollout. Only the isolated battle fixture enables this skill.
create function ro_guard.guild_guardian_open() returns boolean
language sql stable set search_path='' as $$ select false $$;
revoke all on function ro_guard.guild_guardian_open() from public,anon,authenticated;

-- One entry per point. Only expansion may appear more than once.
create view ro_guard.guild_benefits as
  select id,ro_guard.guild_guardian_open() as guardian_open,greatest(level-2,0)-cardinality(research) as points,
    12+cardinality(array_positions(research,'expand')) as capacity,
    jsonb_build_object('expand',cardinality(array_positions(research,'expand')),
      'recall',('recall'=any(research))::int,'guardian',('guardian'=any(research))::int,
      'crystal_hp',('crystal_hp'=any(research))::int,'crystal_regen',('crystal_regen'=any(research))::int) as ranks
  from ro_guard.guilds;
revoke all on ro_guard.guild_benefits from public,anon,authenticated;

-- Keep the existing membership lock, leader-only role editor and both
-- capacity checks (sending a request and actually taking the seat).
do $$
declare
  src text:=pg_get_functiondef('ro_guard.ro_guild_action(text,jsonb)'::regprocedure);
  limit_check text:='(select count(*) from ro_guard.guild_members where guild_id=gid)>=12';
  role_edit text:='update ro_guard.guild_roles set title=val,';
begin
  if array_length(string_to_array(src,limit_check),1)<>3 or strpos(src,role_edit)=0 then
    raise exception 'Unknown guild capacity or permission rule. Check guilds.sql.';
  end if;
  src:=replace(src,limit_check,'(select count(*) from ro_guard.guild_members where guild_id=gid)>='||
    '(select capacity from ro_guard.guild_benefits where id=gid)');
  execute replace(src,role_edit,role_edit||' cast_skill=coalesce((p_data->>''cast_skill'')::boolean,cast_skill),');
end;
$$;

alter function public.ro_guild_snapshot() rename to guild_snapshot_before_research;
alter function public.guild_snapshot_before_research() set schema ro_guard;
alter function public.ro_guild_action(text,jsonb) rename to guild_action_before_research;
alter function public.guild_action_before_research(text,jsonb) set schema ro_guard;
revoke all on function ro_guard.guild_snapshot_before_research(),ro_guard.guild_action_before_research(text,jsonb)
  from public,anon,authenticated;

create function public.ro_guild_snapshot() returns jsonb
language plpgsql security definer set search_path='' as $$
declare
  snapshot jsonb:=ro_guard.guild_snapshot_before_research();
  tree jsonb;
begin
  if snapshot#>>'{guild,member_id}' is null then return snapshot; end if;
  select to_jsonb(b)-'id' into tree from ro_guard.guild_members m join ro_guard.guild_benefits b on b.id=m.guild_id
    where m.member_id=(snapshot#>>'{guild,member_id}')::uuid;
  if tree is null then return snapshot; end if;
  -- The leader always has permission. Roles in the base snapshot are ordered by rank.
  snapshot:=jsonb_set(snapshot,'{guild,roles,0,cast_skill}','true');
  return jsonb_set(snapshot,'{guild,research}',tree);
end;
$$;

create function public.ro_guild_action(p_action text,p_data jsonb) returns text
language plpgsql security definer set search_path='' as $$
declare
  actor uuid;
  gid uuid;
  role_rank integer;
  node text:=p_data->>'node';
  current_rank integer;
  remaining integer;
  recipient uuid;
begin
  if p_action is distinct from 'research' then
    return ro_guard.guild_action_before_research(p_action,p_data);
  end if;
  actor:=ro_guard.guild_actor();
  select g.id into gid from ro_guard.guilds g join ro_guard.guild_members m on m.guild_id=g.id
    where m.owner_id=actor and m.member_id=(p_data->>'member_id')::uuid for update of g;
  select rank into role_rank from ro_guard.guild_members
    where owner_id=actor and guild_id=gid and member_id=(p_data->>'member_id')::uuid;
  if not found then return 'changed'; end if;
  if role_rank<>0 then return 'denied'; end if;
  if node='guardian' and not ro_guard.guild_guardian_open() then return 'research_closed'; end if;
  select (ranks->>node)::int,points into current_rank,remaining
    from ro_guard.guild_benefits where id=gid;
  if current_rank is null then return 'invalid'; end if;
  if current_rank>=(case when node='expand' then 4 else 1 end) then return 'research_learned'; end if;
  -- Replaying an old expansion request cannot buy the next rank.
  if p_data->>'rank' is distinct from (current_rank+1)::text then return 'changed'; end if;
  if remaining<=0 then return 'research_no_points'; end if;
  update ro_guard.guilds set research=array_append(research,node) where id=gid;
  for recipient in select owner_id from ro_guard.guild_members where guild_id=gid loop
    perform ro_guard.guild_notice(recipient,'progress');
  end loop;
  return 'ok';
end;
$$;

-- Redeem the one-time pass first. Check current role and research at cast
-- time, even if the pass was issued just before a demotion.
create or replace function public.ro_redeem_guild_war_pass(p_token uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare
  entry jsonb:=ro_guard.ro_redeem_guild_war_pass(p_token);
begin
  if entry is null then return null; end if;
  return (select entry || jsonb_build_object('cast_skill',m.rank=0 or r.cast_skill,
      'research',case when b.guardian_open then b.ranks else b.ranks-'guardian' end)
    || case when g.level>=2 and g.pixels is not null then jsonb_build_object('pixels',g.pixels) else '{}'::jsonb end
    from ro_guard.war_passes w join ro_guard.guild_members m on m.member_id=w.membership
    join ro_guard.guild_roles r using(guild_id,rank)
    join ro_guard.guilds g on g.id=m.guild_id join ro_guard.guild_benefits b on b.id=g.id
    where w.seat=(entry->>'seat')::uuid and g.id=(entry->>'guild')::uuid);
end;
$$;

-- An opening defender can own the castle before any member comes online.
create function public.ro_guild_crystal(p_guild uuid) returns jsonb
language sql stable security definer set search_path='' as $$
  select jsonb_build_object('crystal_hp',ranks->'crystal_hp','crystal_regen',ranks->'crystal_regen')
    from ro_guard.guild_benefits where id=p_guild;
$$;
revoke all on function public.ro_guild_snapshot(),public.ro_guild_action(text,jsonb),public.ro_guild_crystal(uuid)
  from public,anon,authenticated;
grant execute on function public.ro_guild_snapshot(),public.ro_guild_action(text,jsonb) to authenticated;
grant execute on function public.ro_guild_crystal(uuid) to anon;
notify pgrst,'reload schema';
commit;
