-- Isolated PostgreSQL fixture only. Live delivery requires online peers,
-- but a history read only requires the reader's new, valid play lease.
begin;
set local plpgsql.check_asserts=on;
do $$
declare
  a uuid:=gen_random_uuid(); b uuid:=gen_random_uuid(); c uuid:=gen_random_uuid();
  g uuid:=gen_random_uuid(); ma uuid:=gen_random_uuid(); mb uuid:=gen_random_uuid();
  req uuid:=gen_random_uuid();
  alice text:=jsonb_build_object('sub',a,'session_id',gen_random_uuid())::text;
  bob text:=jsonb_build_object('sub',b,'session_id',gen_random_uuid())::text;
  carol text:=jsonb_build_object('sub',c,'session_id',gen_random_uuid())::text;
  la uuid; lb uuid; lc uuid;
  ka text:=repeat('a',87); kb text:=repeat('b',87);
  pa uuid:=substr(encode(sha256(convert_to('ro-town-whisper-key-v1:'||ka,'UTF8')),'hex'),1,32)::uuid;
  pb uuid:=substr(encode(sha256(convert_to('ro-town-whisper-key-v1:'||kb,'UTF8')),'hex'),1,32)::uuid;
  packet jsonb:=jsonb_build_object('kind','message','from',pa,'to',pb,'messageId',gen_random_uuid(),
    'iv',repeat('a',16),'body',repeat('b',32));
  history jsonb; tid uuid;
begin
  insert into auth.users(id) values(a),(b),(c);
  insert into public.ro_player_profiles(owner_id,handle) values(a,'chat_a'),(b,'chat_b'),(c,'chat_c');
  insert into ro_guard.guilds(id,name,emblem) values(g,'測試公會',1);
  insert into ro_guard.guild_roles values(g,0,'會長',true,true,true),(g,3,'會員',false,false,false);
  insert into ro_guard.guild_members(owner_id,guild_id,rank,member_id)
    values(a,g,3,ma),(b,g,3,mb),(c,g,0,gen_random_uuid());
  insert into public.ro_game_friendships(player_a,player_b,requested_by,request_id)
    values(least(a,b),greatest(a,b),a,req);
  assert not has_function_privilege('anon','public.ro_whisper_send(uuid,uuid,uuid,uuid,jsonb,text)','execute');
  assert not has_function_privilege('anon','public.ro_whisper_history(uuid,uuid)','execute');
  assert not has_table_privilege('authenticated','ro_guard.whisper_messages','select,insert,update,delete');
  set local role authenticated;
  perform set_config('request.jwt.claims',alice,true);
  la:=(ro_cloud_claim(gen_random_uuid())->>'lease_id')::uuid;
  assert ro_friend_presence(la,pa,ka,'town','角色甲',null);
  perform set_config('request.jwt.claims',bob,true);
  lb:=(ro_cloud_claim(gen_random_uuid())->>'lease_id')::uuid;
  assert ro_friend_presence(lb,pb,kb,'town','角色乙',null);
  perform set_config('request.jwt.claims',alice,true);
  assert not ro_whisper_send(la,req,null,null,packet,'未接受');
  select (item->>'whisper_id')::uuid into tid
    from jsonb_array_elements(ro_guild_snapshot()#>'{guild,members}') item
    where item->>'member_id'=mb::text;
  assert tid is not null;
  reset role;
  update public.ro_game_friendships set accepted_at=now() where request_id=req;
  set local role authenticated;
  assert not ro_whisper_send(la,req,ma,mb,packet,'混合');
  assert not ro_whisper_send(lb,null,ma,mb,packet,'錯誤權限');
  assert not ro_whisper_send(la,null,ma,mb,packet||'{"kind":"ack"}', '確認');
  assert not ro_whisper_send(la,null,ma,mb,packet||'{"kind":"party"}','邀請');
  assert not ro_whisper_send(la,null,ma,mb,packet||jsonb_build_object('to',pa),'錯誤收件者');
  assert not ro_whisper_send(la,null,ma,mb,packet,repeat('a',161));
  assert not ro_whisper_send(la,null,ma,mb,packet,'  ');
  assert ro_whisper_send(la,null,ma,mb,packet,'公會私訊');
  assert not ro_whisper_send(la,null,ma,mb,packet,'重送');
  packet:=packet||jsonb_build_object('messageId',gen_random_uuid());
  assert ro_whisper_send(la,req,null,null,packet,'好友私訊');
  assert ro_friend_snapshot()#>>'{contacts,0,has_whispers}'='true';
  assert (ro_friend_snapshot()#>>'{contacts,0,whisper_id}')::uuid=tid;
  assert (ro_guild_snapshot()#>'{guild,members}') @> jsonb_build_array(jsonb_build_object('member_id',mb,'has_whispers',true));
  assert ro_guild_snapshot()::text not like '%私訊%' and ro_friend_snapshot()::text not like '%私訊%';
  perform set_config('request.jwt.claims',carol,true);
  lc:=(ro_cloud_claim(gen_random_uuid())->>'lease_id')::uuid;
  assert ro_whisper_history(lc,tid) is null;
  assert not ro_whisper_send(lc,null,ma,mb,packet,'冒名');
  assert not (ro_guild_snapshot()#>'{guild,members}') @> '[{"has_whispers":true}]'::jsonb;
  perform set_config('request.jwt.claims',bob,true);
  assert ro_whisper_history(lb,tid)#>>'{0,text}'='公會私訊';
  assert ro_whisper_history(lb,tid)#>>'{1,text}'='好友私訊';
  assert ro_whisper_history(lb,tid)#>>'{0,mine}'='false';
  reset role;
  assert not exists(select from realtime.messages where payload::text like '%私訊%');
  assert (select count(*) from realtime.messages where event='friend' and private)=2;
  -- Both routes share a cap, including messages in the opposite direction.
  insert into ro_guard.whisper_messages(thread_id,sender,message_id,body)
    select tid,a,gen_random_uuid(),'m'||n from generate_series(1,98) n order by n;
  set local role authenticated;
  packet:=packet||jsonb_build_object('from',pb,'to',pa,'messageId',gen_random_uuid());
  assert ro_whisper_send(lb,null,mb,ma,packet,'g100');
  assert ro_whisper_send(lb,req,null,null,packet||jsonb_build_object('messageId',gen_random_uuid()),'f100');
  reset role;
  update public.ro_cloud_leases set expires_at=now()-interval '1 minute' where owner_id in (a,b);
  set local role authenticated;
  begin
    perform ro_whisper_history(lb,tid);
    assert false,'expired lease';
  exception when insufficient_privilege then null; end;
  perform set_config('request.jwt.claims',jsonb_build_object('sub',b,'session_id',gen_random_uuid())::text,true);
  lc:=(ro_cloud_claim(gen_random_uuid())->>'lease_id')::uuid;
  assert ro_whisper_history(lb,tid) is null;
  history:=ro_whisper_history(lc,tid);
  assert jsonb_array_length(history)=100 and history#>>'{0,text}'='m1';
  assert history#>>'{98,text}'='g100' and history#>>'{99,text}'='f100';
  assert history#>>'{99,mine}'='true' and not (history->0 ? 'sender');
  -- Removing a friend leaves the guild route active, and vice versa.
  assert ro_change_friend(req,'remove');
  assert jsonb_array_length(ro_whisper_history(lc,tid))=100;
  reset role;
  insert into public.ro_game_friendships(player_a,player_b,requested_by,accepted_at)
    values(least(a,b),greatest(a,b),a,clock_timestamp()) returning request_id into req;
  delete from ro_guard.guild_members where member_id=ma;
  set local role authenticated;
  assert jsonb_array_length(ro_whisper_history(lc,tid))=100;
  assert ro_change_friend(req,'remove');
  assert ro_whisper_history(lc,tid) is null;
  reset role;
  assert not exists(select from ro_guard.whisper_messages);
  insert into ro_guard.guild_members(owner_id,guild_id,rank) values(a,g,3);
  assert exists(select from ro_guard.whisper_threads where player_a=least(a,b) and player_b=greatest(a,b) and id<>tid);
  set local role authenticated;
  assert ro_whisper_history(lc,tid) is null;
  reset role;
  -- Reverse the order: establish a friendship first, then join the guild.
  delete from ro_guard.guild_members where owner_id=a;
  insert into public.ro_game_friendships(player_a,player_b,requested_by,accepted_at)
    values(least(a,b),greatest(a,b),a,clock_timestamp()) returning request_id into req;
  select id into tid from ro_guard.whisper_threads where friendship=req;
  insert into ro_guard.whisper_messages(thread_id,sender,message_id,body) values(tid,b,gen_random_uuid(),'加入前');
  insert into ro_guard.guild_members(owner_id,guild_id,rank) values(a,g,3);
  set local role authenticated;
  assert ro_change_friend(req,'remove');
  assert ro_whisper_history(lc,tid)#>>'{0,text}'='加入前';
  reset role;
  delete from ro_guard.guild_members where owner_id=b;
  assert not exists(select from ro_guard.whisper_threads where id=tid);
  assert not exists(select from ro_guard.whisper_messages where thread_id=tid);
end;
$$;
rollback;
