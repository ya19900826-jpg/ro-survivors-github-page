-- Disposable database only, after server/guild-admin-overview.sql.
begin;
set local plpgsql.check_asserts=on;
do $$
declare
  operator uuid:=gen_random_uuid();
  leader uuid:=gen_random_uuid();
  member uuid:=gen_random_uuid();
  gid uuid:=gen_random_uuid();
  other uuid:=gen_random_uuid();
  listing jsonb;
  detail jsonb;
begin
  insert into auth.users(id) values(operator),(leader),(member);
  insert into public.ro_player_profiles(owner_id,handle,display_name)
    values(operator,'overview_ops',null),(leader,'overview_lead','隊長'),(member,'overview_member',null);
  insert into ro_guard.guild_war_admins values(operator);
  insert into ro_guard.guild_emblem_reviewers values(leader);
  insert into ro_guard.guilds(id,name,emblem,xp,merit_total,merit_available,created_at)
    values(gid,'總覽公會',4,50,300,120,'2026-01-01'),(other,'另一公會',1,0,900,900,'2026-02-01');
  insert into ro_guard.guild_roles(guild_id,rank,title,invite,edit,kick)
    values(gid,0,'會長',true,true,true),(gid,3,'新人',false,false,false);
  insert into ro_guard.guild_members(owner_id,guild_id,rank) values(leader,gid,0),(member,gid,3);

  assert not has_function_privilege('anon','public.ro_guild_admin_list(text,text,integer)','execute');
  assert not has_function_privilege('anon','public.ro_guild_admin_detail(uuid)','execute');
  assert not has_function_privilege('authenticated','ro_guard.guild_overview_admin()','execute');

  set local role authenticated;
  -- Neither a guild leader nor an emblem reviewer may read the overview.
  perform set_config('request.jwt.claims',jsonb_build_object('sub',leader,'session_id',gen_random_uuid())::text,true);
  begin perform ro_guild_admin_list();assert false,'leader listed guilds';
  exception when insufficient_privilege then null;end;
  begin perform ro_guild_admin_detail(gid);assert false,'leader read a guild';
  exception when insufficient_privilege then null;end;

  -- The operator needs no play lease.
  perform set_config('request.jwt.claims',jsonb_build_object('sub',operator,'session_id',gen_random_uuid())::text,true);
  listing:=ro_guild_admin_list('總覽');
  assert listing->>'total'='1' and listing->>'page'='1';
  assert listing#>>'{items,0,leader}'='隊長' and listing#>>'{items,0,level}'='2';
  assert listing#>>'{items,0,member_count}'='2' and listing#>>'{items,0,capacity}'='12';
  assert listing#>>'{items,0,merit_total}'='300';
  assert ro_guild_admin_list('公會','merit',1)#>>'{items,0,name}'='另一公會';
  assert ro_guild_admin_list('公會','level',1)#>>'{items,0,name}'='總覽公會';
  assert ro_guild_admin_list('公會','members',99)#>>'{items,0,name}'='總覽公會';
  assert ro_guild_admin_list('公會','newest',1)#>>'{items,0,name}'='另一公會';
  assert ro_guild_admin_list('沒有這個公會')->'items'='[]'::jsonb;
  begin perform ro_guild_admin_list('','unknown');assert false,'unknown ordering accepted';
  exception when invalid_parameter_value then null;end;

  detail:=ro_guild_admin_detail(gid);
  assert detail->>'xp'='50' and detail->>'merit_available'='120' and detail->>'merit_total'='300';
  assert jsonb_path_query_array(detail,'$.members[*].title')='["會長","新人"]'::jsonb;
  assert detail#>>'{members,1,name}'='overview_member';
  assert detail#>>'{members,0,online}'='false';
  assert detail::text not like '%'||leader::text||'%','account id exposed';
  assert ro_guild_admin_detail(gen_random_uuid()) is null;
end $$;
rollback;
