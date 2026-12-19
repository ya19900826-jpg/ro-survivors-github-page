-- Run only on the disposable guild database.
begin;
set local plpgsql.check_asserts=on;
do $$
declare
  a uuid:=gen_random_uuid(); b uuid:=gen_random_uuid(); gid uuid:=gen_random_uuid();
  alice text:=jsonb_build_object('sub',a,'session_id',gen_random_uuid())::text;
  bob text:=jsonb_build_object('sub',b,'session_id',gen_random_uuid())::text;
  leader jsonb; member jsonb; g jsonb; ticket uuid;
begin
  insert into auth.users(id) values(a),(b);
  insert into public.ro_player_profiles(owner_id,handle) values(a,'techlead'),(b,'techmember');
  insert into ro_guard.guilds(id,name,emblem,xp) values(gid,'公會研發',0,50);
  insert into ro_guard.guild_roles values(gid,0,'會長',true,true,true),(gid,3,'會員',false,false,false);
  insert into ro_guard.guild_members(owner_id,guild_id,rank) values(a,gid,0),(b,gid,3);
  assert not has_table_privilege('authenticated','ro_guard.guild_benefits','select');
  assert not has_function_privilege('authenticated','ro_guard.guild_snapshot_before_research()','execute');
  set local role authenticated;
  perform set_config('request.jwt.claims',alice,true);
  perform ro_cloud_claim(gen_random_uuid());
  g:=ro_guild_snapshot()->'guild';
  leader:=jsonb_build_object('member_id',g->>'member_id','rank',1);
  assert g#>>'{roles,0,cast_skill}'='true' and g#>>'{roles,1,cast_skill}'='false';
  assert g->>'level'='2' and g#>>'{research,points}'='0' and g#>>'{research,capacity}'='12';
  assert ro_guild_action('research',leader||'{"node":"expand"}')='research_no_points';
  reset role;
  update ro_guard.guilds set xp=150 where id=gid;
  set local role authenticated;
  assert ro_guild_snapshot()#>>'{guild,research,points}'='1';
  assert ro_guild_action('research',leader||'{"node":"unknown"}')='invalid';
  assert ro_guild_action('research',leader||'{"node":"recall"}')='ok';
  assert ro_guild_action('research',leader||'{"node":"recall"}')='research_learned';
  assert ro_guild_action('research',leader||'{"node":"expand","points":10}')='research_no_points';
  ticket:=ro_guild_war_pass();
  set local role anon;
  assert ro_guild_crystal(gid)='{"crystal_hp":0,"crystal_regen":0}'::jsonb;
  assert ro_redeem_guild_war_pass(ticket) @> '{"cast_skill":true,"research":{"recall":1}}';
  assert ro_redeem_guild_war_pass(ticket) is null;
  reset role;
  update ro_guard.guilds set xp=1550 where id=gid;
  set local role authenticated;
  assert ro_guild_snapshot()#>>'{guild,research,guardian_open}'='false';
  assert ro_guild_action('research',leader||'{"node":"guardian","guardian_open":true}')='research_closed';
  assert ro_guild_snapshot()#>>'{guild,research,points}'='3';
  assert ro_guild_action('research',leader||'{"node":"crystal"}')='invalid';
  assert ro_guild_action('research',leader||'{"node":"crystal_regen"}')='ok';
  assert ro_guild_action('research',leader||'{"node":"crystal_hp"}')='ok';
  assert ro_guild_action('research',leader||'{"node":"crystal_regen"}')='research_learned';
  assert ro_guild_action('research',leader||'{"node":"crystal_hp"}')='research_learned';
  assert ro_guild_snapshot()#>'{guild,research,ranks}' @> '{"crystal_hp":1,"crystal_regen":1}';
  perform set_config('request.jwt.claims',bob,true);
  perform ro_cloud_claim(gen_random_uuid());
  g:=ro_guild_snapshot()->'guild';
  member:=jsonb_build_object('member_id',g->>'member_id','rank',1);
  assert g#>>'{research,ranks,guardian}'='0' and g#>>'{research,points}'='1';
  assert ro_guild_action('research',leader||'{"node":"expand"}')='changed';
  assert ro_guild_action('role',member||'{"rank":3,"value":"會員","cast_skill":true}')='denied';
  ticket:=ro_guild_war_pass();
  set local role anon;
  assert ro_guild_crystal(gid)='{"crystal_hp":1,"crystal_regen":1}'::jsonb;
  assert ro_redeem_guild_war_pass(ticket) @> '{"cast_skill":false,"research":{"crystal_hp":1,"crystal_regen":1}}';
  set local role authenticated;
  perform set_config('request.jwt.claims',alice,true);
  assert ro_guild_action('role',leader||'{"rank":3,"value":"會員","cast_skill":true}')='ok';
  perform set_config('request.jwt.claims',bob,true);
  assert ro_guild_action('research',member||'{"node":"expand"}')='denied';
  ticket:=ro_guild_war_pass();
  set local role anon;
  assert ro_redeem_guild_war_pass(ticket) @> '{"cast_skill":true}';
  set local role authenticated;
  ticket:=ro_guild_war_pass();
  perform set_config('request.jwt.claims',alice,true);
  assert ro_guild_action('role',leader||'{"rank":3,"value":"會員","cast_skill":false}')='ok';
  set local role anon;
  assert ro_redeem_guild_war_pass(ticket) @> '{"cast_skill":false}';
  reset role;
  -- Even a stored test unlock must not authorize a cast while closed.
  update ro_guard.guilds set research=array_append(research,'guardian') where id=gid;
  set local role authenticated;
  ticket:=ro_guild_war_pass();
  set local role anon;
  assert not ((ro_redeem_guild_war_pass(ticket)->'research')?'guardian');
  reset role;
end;
$$;
-- Both sending and accepting a request must use the researched limit.
do $$
declare
  leader uuid:=gen_random_uuid(); gid uuid:=gen_random_uuid();
  next_member uuid; m jsonb; request_id uuid; i integer;
begin
  insert into ro_guard.guilds(id,name,emblem,xp) values(gid,'擴編測試',0,1550);
  insert into ro_guard.guild_roles values(gid,0,'會長',true,true,true),(gid,3,'會員',false,false,false);
  for i in 1..17 loop
    next_member:=case when i=1 then leader else gen_random_uuid() end;
    insert into auth.users(id) values(next_member);
    insert into public.ro_player_profiles(owner_id,handle) values(next_member,'expand_'||i);
    if i<=12 then
      insert into ro_guard.guild_members(owner_id,guild_id,rank) values(next_member,gid,case when i=1 then 0 else 3 end);
    else
      insert into ro_guard.guild_requests(guild_id,candidate) values(gid,next_member);
    end if;
  end loop;
  set local role authenticated;
  perform set_config('request.jwt.claims',jsonb_build_object('sub',leader,'session_id',gen_random_uuid())::text,true);
  perform ro_cloud_claim(gen_random_uuid());
  m:=jsonb_build_object('member_id',ro_guild_snapshot()#>>'{guild,member_id}');
  assert ro_guild_snapshot()#>>'{guild,research,points}'='4';
  for i in 13..17 loop
    select (item->>'id')::uuid into request_id from jsonb_array_elements(ro_guild_snapshot()->'requests') item
      where item->>'handle'='expand_'||i;
    assert ro_guild_action('invite',m||'{"value":"expand_17"}')='full';
    assert ro_guild_action('accept',jsonb_build_object('request',request_id))='full';
    exit when i=17;
    assert ro_guild_action('research',m||jsonb_build_object('node','expand','rank',i-12))='ok';
    assert ro_guild_action('research',m||jsonb_build_object('node','expand','rank',i-12)) in ('changed','research_learned');
    assert (ro_guild_snapshot()#>>'{guild,research,capacity}')::int=i;
    assert ro_guild_action('accept',jsonb_build_object('request',request_id))='ok';
  end loop;
  assert jsonb_array_length(ro_guild_snapshot()#>'{guild,members}')=16;
  assert ro_guild_action('research',m||'{"node":"expand","rank":5}')='research_learned';
  assert ro_guild_snapshot()#>>'{guild,research,points}'='0';
end;
$$;
rollback;
