-- Disposable database only. Simulate a guild with approved and pending art
-- from before the level migration, then earn the unlock via all three paths.
begin;
set local plpgsql.check_asserts=on;
do $$
declare
  a uuid:=gen_random_uuid(); b uuid:=gen_random_uuid(); gid uuid:=gen_random_uuid();
  crest uuid:=gen_random_uuid(); pass uuid; m jsonb; info jsonb;
  art text:='webp:UklGRiQAAABXRUJQVlA4TBcAAAAvP8APAAdQlbK2pv8BICH8f69F9D/1AwA=';
  draft text:='webp:UklGRiQAAABXRUJQVlA4TBcAAAAvP8APEAfQvW61roEBICH8f69F9D/1AwA=';
  key text:=repeat('a',64);
  alice text:=jsonb_build_object('sub',a,'session_id',gen_random_uuid())::text;
  bob text:=jsonb_build_object('sub',b,'session_id',gen_random_uuid())::text;
  doc jsonb:='{"format":"ro-survivors-save","version":1,"data":{"ro-survivors.characters.v1":[{"id":"test","slot":0,"level":3,"jobLevel":2,"look":{},"equipped":{},"record":{"wins":10,"runs":20},"stagesCleared":[]}],"ro-survivors.achievements.v1":{"runs":20,"wins":10}}}';
  won jsonb:=jsonb_set(jsonb_set(doc,'{data,ro-survivors.achievements.v1}','{"runs":21,"wins":11}'),
    '{data,ro-survivors.characters.v1,0,record}','{"runs":21,"wins":11}');
  batch jsonb; other_guild uuid:=gen_random_uuid();
begin
  insert into auth.users(id) values(a),(b);
  insert into public.ro_player_profiles(owner_id,handle) values(a,'warlead'),(b,'warmate');
  insert into ro_guard.guilds(id,name,emblem,pixels,emblem_id) values(gid,'公會測試',4,art,crest);
  insert into ro_guard.guild_roles values(gid,0,'會長',true,true,true),(gid,3,'成員',false,false,false);
  insert into ro_guard.guild_members(owner_id,guild_id,rank) values(a,gid,0),(b,gid,3);
  insert into ro_guard.guild_emblem_reviewers values(b);
  insert into ro_guard.guild_emblem_submissions(guild_id,pixels) values(gid,draft);
  insert into ro_guard.guild_war_sender(digest) values(sha256(convert_to(key,'UTF8')));
  assert not has_table_privilege('authenticated','ro_guard.guild_war_sender','select');
  assert not has_function_privilege('authenticated','ro_guard.add_guild_xp(uuid,integer)','execute');
  assert not has_function_privilege('authenticated','ro_guard.guild_action_before_levels(text,jsonb)','execute');
  assert not has_table_privilege('authenticated','ro_guard.guild_war_merit','insert');
  assert not has_table_privilege('anon','ro_guard.guild_war_merit','select');
  assert not has_function_privilege('authenticated','public.ro_guild_war_settle(text,uuid,bigint,integer,integer,boolean)','execute');
  assert not has_function_privilege('authenticated','ro_guard.guild_snapshot_before_merit()','execute');
  set local role authenticated;
  perform set_config('request.jwt.claims',alice,true);
  perform ro_cloud_claim(gen_random_uuid());
  info:=ro_guild_snapshot()->'guild';
  assert info->>'level'='1' and info->>'xp'='0' and not(info ? 'pixels' or info ? 'emblem_id' or info ? 'submission');
  assert info->'xp_thresholds'='[0,50,150,350,750,1550]'::jsonb;
  assert (info->>'saved_emblem')::boolean and (info->>'saved_submission')::boolean;
  m:=jsonb_build_object('member_id',info->>'member_id');
  assert ro_guild_action('emblem',m||'{"emblem":8}')='ok';
  assert ro_guild_action('emblem',m||jsonb_build_object('pixels',art))='level_required';
  assert ro_guild_emblems(array[crest])='{}'::jsonb;
  pass:=ro_guild_war_pass();
  set local role anon;
  assert not (ro_redeem_guild_war_pass(pass)?'pixels');
  assert jsonb_array_length(ro_guild_emblem_removals())=1;
  begin
    perform ro_guild_war_progress(repeat('b',64),gid,0,100,500);
    assert false,'untrusted battle score';
  exception when insufficient_privilege then null; end;
  set local role authenticated;
  assert ro_guild_action('check_in','{}')='changed';
  assert ro_guild_action('check_in',m||'{"xp":9999}')='ok';
  assert ro_guild_action('check_in',m)='checked_in';
  assert ro_guild_snapshot()#>>'{guild,xp}'='5';
  perform set_config('request.jwt.claims',bob,true);
  perform ro_cloud_claim(gen_random_uuid());
  assert ro_guild_action('check_in',m)='changed';
  assert ro_guild_action('check_in',jsonb_build_object('member_id',ro_guild_snapshot()#>>'{guild,member_id}'))='ok';
  assert ro_guild_snapshot()#>>'{guild,xp}'='10';
  reset role;
  insert into public.ro_cloud_saves(owner_id,save) values(b,doc);
  assert (select xp from ro_guard.guilds where id=gid)=10;
  update public.ro_cloud_saves set save=won where owner_id=b;
  assert (select xp from ro_guard.guilds where id=gid)=11;
  update public.ro_cloud_saves set save=doc where owner_id=b;
  update public.ro_cloud_saves set save=won where owner_id=b;
  assert (select xp from ro_guard.guilds where id=gid)=11,'replay paid twice';
  -- Five more victories from another character arrive together. Only four
  -- slots are left on this account today, so the sixth victory earns nothing.
  batch:=jsonb_set(jsonb_set(won,'{data,ro-survivors.achievements.v1}','{"runs":26,"wins":16}'),
    '{data,ro-survivors.characters.v1,1}',(doc#>'{data,ro-survivors.characters.v1,0}')||
    '{"id":"second","slot":1,"record":{"wins":5,"runs":5}}');
  update public.ro_cloud_saves set save=batch where owner_id=b;
  assert (select xp from ro_guard.guilds where id=gid)=15;
  assert ro_guild_snapshot()#>>'{guild,expeditions_today}'='5';
  insert into ro_guard.guilds(id,name,emblem) values(other_guild,'轉會測試',0);
  insert into ro_guard.guild_roles values(other_guild,3,'成員',false,false,false);
  update ro_guard.guild_members set guild_id=other_guild where owner_id=b;
  batch:=jsonb_set(jsonb_set(batch,'{data,ro-survivors.achievements.v1}','{"runs":27,"wins":17}'),
    '{data,ro-survivors.characters.v1,1,record}','{"wins":6,"runs":6}');
  update public.ro_cloud_saves set save=batch where owner_id=b;
  assert (select xp from ro_guard.guilds where id=other_guild)=0,'switching guild bypassed daily cap';
  update ro_guard.guild_members set guild_id=gid where owner_id=b;
  insert into public.ro_cloud_saves(owner_id,save) values(a,doc);
  update public.ro_cloud_saves set save=won where owner_id=a;
  assert (select xp from ro_guard.guilds where id=gid)=16,'different members must have separate allowances';
  assert (select credited_day from ro_guard.guild_win_totals where owner_id=b)
    =(statement_timestamp() at time zone 'Asia/Taipei')::date;
  update ro_guard.guild_win_totals set credited_day=credited_day-1 where owner_id=b;
  assert ro_guild_snapshot()#>>'{guild,expeditions_today}'='0';
  update public.ro_cloud_saves set save=won where owner_id=b;
  update public.ro_cloud_saves set save=batch where owner_id=b;
  assert (select xp from ro_guard.guilds where id=gid)=16,'surplus wins carried over';
  batch:=jsonb_set(jsonb_set(batch,'{data,ro-survivors.achievements.v1}','{"runs":31,"wins":21}'),
    '{data,ro-survivors.characters.v1,1,record}','{"wins":10,"runs":10}');
  update public.ro_cloud_saves set save=batch where owner_id=b;
  assert ro_guild_snapshot()#>>'{guild,expeditions_today}'='4';
  update public.ro_cloud_saves set save=jsonb_set(batch,'{data,ro-survivors.achievements.v1}','{"runs":50,"wins":40}') where owner_id=b;
  assert (select xp from ro_guard.guilds where id=gid)=20,'unverified account totals awarded XP';
  set local role anon;
  assert ro_guild_war_progress(key,gid,0,2,9)='ok';
  assert ro_guild_war_progress(key,gid,0,2,9)='ok';
  assert ro_guild_war_progress(key,gid,0,1,2)='ok';
  set local role authenticated;
  perform set_config('request.jwt.claims',alice,true);
  info:=ro_guild_snapshot()->'guild';
  assert info->>'xp'='49' and info->>'level'='1' and info->>'emblem'='8';
  assert info->'war_merit'=jsonb_build_object('guild',gid,'total',0,'available',0),'live XP minted spendable merit';
  assert not (info?'pixels');
  set local role anon;
  begin
    perform ro_guild_war_settle(repeat('b',64),gid,0,2,10);
    assert false,'untrusted settlement';
  exception when insufficient_privilege then null; end;
  assert ro_guild_war_settle(key,gid,0,-1,10)='invalid';
  assert ro_guild_war_settle(key,gid,0,2,10,true)='ok';
  assert ro_guild_war_settle(key,gid,0,2,10,true)='ok';
  assert ro_guild_emblem_removals()='[]'::jsonb;
  assert ro_guild_emblems(array[crest])->crest::text->>'pixels'=art;
  set local role authenticated;
  info:=ro_guild_snapshot()->'guild';
  assert info->>'xp'='50' and info->>'level'='2' and info->>'pixels'=art;
  assert info->'war_merit'=jsonb_build_object('guild',gid,'total',120,'available',120);
  assert info#>>'{submission,pixels}'=draft;
  pass:=ro_guild_war_pass();
  set local role anon;
  assert ro_redeem_guild_war_pass(pass)->>'pixels'=art;
  assert ro_guild_war_progress(key,gid,3612345,25,1)='ok';
  -- A battle can cross multiple levels. Both expeditions and the next war
  -- report must still award XP beyond the old 250 cap.
  reset role;
  assert (select xp=301 and level=3 from ro_guard.guilds where id=gid);
  update public.ro_cloud_saves set save=batch where owner_id=a;
  assert (select xp from ro_guard.guilds where id=gid)=305;
  set local role anon;
  assert ro_guild_war_progress(key,gid,3612346,125,0)='ok';
  set local role authenticated;
  info:=ro_guild_snapshot()->'guild';
  assert info->>'xp'='1550' and info->>'level'='6';
  assert ro_guild_action('check_in',m)='level_max';
  -- Simulate a future redemption. Only newly earned merit may be added back.
  reset role;
  update ro_guard.guilds set merit_available=12 where id=gid;
  set local role anon;
  assert ro_guild_war_settle(key,gid,3612345,25,1)='ok';
  assert ro_guild_war_settle(key,gid,7200000,0,3)='ok';
  assert ro_guild_war_settle(key,gid,0,2,10,true)='ok';
  assert ro_guild_war_settle(key,gid,10800000,0,0,true)='ok';
  assert ro_guild_war_settle(key,gid,10800000,0,0,true)='ok';
  set local role authenticated;
  info:=ro_guild_snapshot()->'guild';
  assert info->>'xp'='1550' and info->'war_merit'=jsonb_build_object('guild',gid,'total',349,'available',241);
  perform set_config('request.jwt.claims',bob,true);
  assert ro_guild_snapshot()#>'{guild,war_merit}'=info->'war_merit','members must share one balance';
  reset role;
  assert (select count(*) from ro_guard.guild_war_merit where guild_id=gid)=4;
  assert (select points from ro_guard.guild_war_merit where guild_id=gid and started=10800000 and winner)=100;
  update ro_guard.guild_members set guild_id=other_guild where owner_id=b;
  set local role authenticated;
  assert ro_guild_snapshot()#>>'{guild,war_merit,total}'='0','merit followed a departing member';
end;
$$;
rollback;
