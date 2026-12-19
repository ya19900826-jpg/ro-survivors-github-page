-- Disposable database only, after server/guild-directory.sql.
begin;
set local plpgsql.check_asserts=on;
do $$
declare
  player uuid:=gen_random_uuid();
  leader uuid:=gen_random_uuid();
  gid uuid:=gen_random_uuid();
  art text:='webp:UklGRiQAAABXRUJQVlA4TBcAAAAvP8APAAdQlbK2pv8BICH8f69F9D/1AwA=';
  listing jsonb;
begin
  insert into auth.users(id) values(player),(leader);
  insert into public.ro_player_profiles(owner_id,handle) values(player,'applicant'),(leader,'founder');
  assert not has_function_privilege('anon','public.ro_guild_directory(text,integer)','execute');
  set local role authenticated;
  perform set_config('request.jwt.claims',jsonb_build_object('sub',player,'session_id',gen_random_uuid())::text,true);
  begin
    perform ro_guild_directory();
    assert false,'missing lease accepted';
  exception when insufficient_privilege then null; end;
  perform ro_cloud_claim(gen_random_uuid());
  assert ro_guild_directory()='{"page":1,"pages":1,"items":[]}'::jsonb;
  begin
    perform ro_guild_directory('unknown');
    assert false,'unknown ordering accepted';
  exception when invalid_parameter_value then null; end;
  reset role;
  insert into ro_guard.guilds(id,name,emblem,pixels,emblem_id,notice,created_at)
    values(gid,'老公會',4,art,gen_random_uuid(),'會員公告','2026-01-01');
  insert into ro_guard.guild_roles values(gid,0,'會長',true,true,true);
  insert into ro_guard.guild_members(owner_id,guild_id,rank) values(leader,gid,0);
  set local role authenticated;
  assert ro_guild_action('apply','{"value":"老公會"}')='ok';
  -- Pending applicants do not occupy seats. Locked artwork and private fields stay hidden.
  assert ro_guild_directory()#>'{items,0}'=
    '{"name":"老公會","level":1,"emblem":4,"member_count":1,"capacity":12,"pixels":null}'::jsonb;
  reset role;
  update ro_guard.guilds set xp=1550,research=array['expand','expand','expand','expand'] where id=gid;
  insert into ro_guard.guilds(name,emblem,xp,created_at)
    select '公會'||n,1,50,'2026-01-01'::date+n from generate_series(1,5) n;
  set local role authenticated;
  listing:=ro_guild_directory();
  assert listing#>>'{items,0,pixels}'=art and listing->>'pages'='2';
  assert listing#>>'{items,0,capacity}'='16' and listing#>>'{items,1,capacity}'='12';
  assert jsonb_path_query_array(listing,'$.items[*].name')='["老公會","公會5","公會4","公會3","公會2"]'::jsonb;
  assert ro_guild_directory('level',2)#>>'{items,0,name}'='公會1';
  assert ro_guild_directory('newest')#>>'{items,0,name}'='公會5';
  listing:=ro_guild_directory('newest',99);
  assert listing->>'page'='2' and listing#>>'{items,0,name}'='老公會';
end;
$$;
rollback;
