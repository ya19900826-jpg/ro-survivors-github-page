-- Disposable guild database only.
begin;
set local plpgsql.check_asserts=on;
do $$
declare
  a uuid:=gen_random_uuid(); b uuid:=gen_random_uuid(); c uuid:=gen_random_uuid();
  alice text:=jsonb_build_object('sub',a,'session_id',gen_random_uuid())::text;
  bob text:=jsonb_build_object('sub',b,'session_id',gen_random_uuid())::text;
  cat text:=jsonb_build_object('sub',c,'session_id',gen_random_uuid())::text;
  gid uuid:=gen_random_uuid();
  leader jsonb; deputy jsonb; original jsonb; renamed jsonb; deadline timestamptz;
  ticket uuid; request_id text;
begin
  insert into auth.users(id) values(a),(b),(c);
  insert into public.ro_player_profiles(owner_id,handle) values(a,'rename_lead'),(b,'rename_deputy'),(c,'rename_guest');
  insert into ro_guard.guilds(id,name,emblem,notice,xp,research,merit_total,merit_available,pixels,emblem_id)
    values(gid,'原公會',4,'保留公告',355,array['expand','recall'],112,90,
      'webp:UklGRiQAAABXRUJQVlA4TBcAAAAvP8APAAdQlbK2pv8BICH8f69F9D/1AwA=',gen_random_uuid());
  insert into ro_guard.guilds(name,emblem) values('Taken',0);
  insert into ro_guard.guild_roles values(gid,0,'團長',true,true,true),(gid,1,'副團長',true,true,true);
  insert into ro_guard.guild_members(owner_id,guild_id,rank) values(a,gid,0),(b,gid,1);
  set local role authenticated;
  perform set_config('request.jwt.claims',cat,true);
  perform ro_cloud_claim(gen_random_uuid());
  assert ro_guild_action('apply','{"value":"原公會"}')='ok';
  request_id:=ro_guild_snapshot()#>>'{requests,0,id}';

  perform set_config('request.jwt.claims',bob,true);
  perform ro_cloud_claim(gen_random_uuid());
  deputy:=jsonb_build_object('member_id',ro_guild_snapshot()#>>'{guild,member_id}');
  assert ro_guild_action('rename',deputy||'{"value":"越權改名","rank":0}')='denied';
  perform set_config('request.jwt.claims',alice,true);
  perform ro_cloud_claim(gen_random_uuid());
  leader:=jsonb_build_object('member_id',ro_guild_snapshot()#>>'{guild,member_id}');
  assert ro_guild_action('rename',deputy||'{"value":"錯誤會籍"}')='changed';
  assert ro_guild_action('rename',leader||'{"value":" 原公會 "}')='name_unchanged';
  assert ro_guild_action('rename',leader||'{"value":" taken "}')='name_taken';
  assert ro_guild_action('rename',leader||'{"value":" x "}')='invalid';
  assert ro_guild_action('rename',leader||'{"value":"01234567890123456"}')='invalid';
  assert ro_guild_action('rename',leader||'{"value":"新\u200b名"}')='invalid';
  assert ro_guild_action('rename',leader||'{"value":"新\n名"}')='invalid';
  assert ro_guild_action('rename',leader||'{"value":123}')='invalid';
  assert ro_guild_action('rename',leader)='invalid';

  assert ro_guild_action('check_in',leader)='ok';
  assert ro_guild_action('chat',leader||'{"value":"保留聊天"}')='ok';
  original:=ro_guild_snapshot();
  assert original#>'{guild,rename_available_at}'='null'::jsonb;
  ticket:=ro_guild_war_pass();
  assert ro_guild_action('rename',leader||'{"value":" 新公會 ","xp":0,"emblem":0}')='ok';
  renamed:=ro_guild_snapshot();
  deadline:=(renamed#>>'{guild,rename_available_at}')::timestamptz;
  assert deadline between statement_timestamp()+interval '120 hours' and clock_timestamp()+interval '120 hours';
  -- Compare the complete snapshot including guild ID, members, roles, chat, artwork and progress.
  original:=jsonb_set(original,'{requests,0,name}','"新公會"');
  assert renamed=jsonb_set(jsonb_set(original,'{guild,name}','"新公會"'),
    '{guild,rename_available_at}',to_jsonb(deadline));
  assert ro_guild_directory()#>>'{items,0,name}'='新公會';
  assert ro_guild_action('rename',leader||'{"value":"連續改名","rename_available_at":null}')='rename_cooldown';
  set local role anon;
  assert ro_redeem_guild_war_pass(ticket) @> jsonb_build_object('guild',gid,'name','新公會');
  reset role;
  assert (select count(*) from realtime.messages where event='guild' and payload='{"kind":"rename"}'
    and private and topic in ('ro-play:'||b,'ro-play:'||c))=2;
  set local role authenticated;
  perform set_config('request.jwt.claims',cat,true);
  assert ro_guild_snapshot()#>>'{requests,0,name}'='新公會';
  assert ro_guild_snapshot()#>>'{requests,0,id}'=request_id;
  perform set_config('request.jwt.claims',alice,true);
  assert ro_guild_action('transfer',leader||jsonb_build_object('target',deputy->>'member_id'))='ok';
  assert ro_guild_action('rename',leader||'{"value":"舊會長"}')='denied';
  perform set_config('request.jwt.claims',bob,true);
  assert ro_guild_action('rename',deputy||'{"value":"繞過限制"}')='rename_cooldown';
  reset role;
  update ro_guard.guilds set rename_available_at=clock_timestamp() where id=gid;
  set local role authenticated;
  assert ro_guild_snapshot()#>'{guild,rename_available_at}'='null'::jsonb;
  assert ro_guild_action('rename',deputy||'{"value":"新名"}')='ok';
end;
$$;
rollback;
