-- Apply after friend-presence.sql, guild-members.sql and guild-war-merit.sql.
-- The chat cap lives in the original action, behind the emblem/level wrappers.
begin;
set local lock_timeout='3s';

do $$
declare
  src text := pg_get_functiondef('ro_guard.ro_guild_action(text,jsonb)'::regprocedure);
  old_limit text := 'from ro_guard.guild_messages where guild_id=gid order by id desc offset 50 limit 1';
  new_limit text := replace(old_limit,'offset 50','offset 100');
begin
  if strpos(src,old_limit)>0 then
    execute replace(src,old_limit,new_limit);
  elsif strpos(src,new_limit)=0 then
    raise exception 'Unknown guild chat retention rule. Check the installed guild migration.';
  end if;
end;
$$;

-- One opaque conversation per unordered account pair. The last association
-- to disappear deletes the thread and its messages, including during cascades.
create table if not exists ro_guard.whisper_threads (
  id uuid primary key default gen_random_uuid(),
  player_a uuid not null references public.ro_player_profiles(owner_id) on delete cascade,
  player_b uuid not null references public.ro_player_profiles(owner_id) on delete cascade,
  friendship uuid unique references public.ro_game_friendships(request_id) on delete set null,
  guild_id uuid references ro_guard.guilds(id) on delete set null,
  unique(player_a,player_b),
  check (player_a<player_b)
);
create index if not exists whisper_thread_guild on ro_guard.whisper_threads(guild_id) where guild_id is not null;
create index if not exists whisper_thread_b on ro_guard.whisper_threads(player_b);
create table if not exists ro_guard.whisper_messages (
  id bigint generated always as identity primary key,
  thread_id uuid not null references ro_guard.whisper_threads on delete cascade,
  sender uuid not null,
  message_id uuid not null,
  body text not null check (char_length(body) between 1 and 160),
  sent_at timestamptz not null default clock_timestamp(),
  unique(thread_id,sender,message_id)
);
alter table ro_guard.whisper_threads enable row level security;
alter table ro_guard.whisper_messages enable row level security;
revoke all on ro_guard.whisper_threads,ro_guard.whisper_messages from public,anon,authenticated;
create index if not exists whisper_log on ro_guard.whisper_messages(thread_id,id desc);

-- Both removals update the same row. A simultaneous unfriend and guild
-- departure cannot each conclude that the other relationship still exists.
create or replace function ro_guard.unlink_whisper() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  delete from ro_guard.whisper_threads where id=new.id and guild_id is null and friendship is null;
  return null;
end;
$$;
create or replace trigger unlink_whisper after update of friendship,guild_id on ro_guard.whisper_threads
  for each row when (new.friendship is null and new.guild_id is null)
  execute function ro_guard.unlink_whisper();

create or replace function ro_guard.link_friend_whisper() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  if new.accepted_at is not null then
    insert into ro_guard.whisper_threads(player_a,player_b,friendship)
      values(new.player_a,new.player_b,new.request_id)
      on conflict(player_a,player_b) do update set friendship=excluded.friendship;
  elsif tg_op='UPDATE' then
    update ro_guard.whisper_threads set friendship=null where friendship=old.request_id;
  end if;
  return null;
end;
$$;
create or replace trigger link_friend_whisper after insert or update of accepted_at on public.ro_game_friendships
  for each row execute function ro_guard.link_friend_whisper();

create or replace function ro_guard.link_guild_whisper() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  if tg_op<>'INSERT' then
    update ro_guard.whisper_threads set guild_id=null
      where guild_id=old.guild_id and old.owner_id in (player_a,player_b);
  end if;
  if tg_op<>'DELETE' then
    insert into ro_guard.whisper_threads(player_a,player_b,guild_id)
      select least(new.owner_id,m.owner_id),greatest(new.owner_id,m.owner_id),new.guild_id
      from ro_guard.guild_members m where m.guild_id=new.guild_id and m.owner_id<>new.owner_id
      order by 1,2 on conflict(player_a,player_b) do update set guild_id=excluded.guild_id;
  end if;
  return null;
end;
$$;
create or replace trigger link_guild_whisper after insert or delete or update of guild_id on ro_guard.guild_members
  for each row execute function ro_guard.link_guild_whisper();
revoke all on function ro_guard.unlink_whisper(),ro_guard.link_friend_whisper(),ro_guard.link_guild_whisper()
  from public,anon,authenticated;

insert into ro_guard.whisper_threads(player_a,player_b,friendship)
  select player_a,player_b,request_id from public.ro_game_friendships where accepted_at is not null
  on conflict(player_a,player_b) do update set friendship=excluded.friendship;
insert into ro_guard.whisper_threads(player_a,player_b,guild_id)
  select a.owner_id,b.owner_id,a.guild_id from ro_guard.guild_members a
  join ro_guard.guild_members b on b.guild_id=a.guild_id and a.owner_id<b.owner_id
  on conflict(player_a,player_b) do update set guild_id=excluded.guild_id;

-- Return only a pair-specific reference and an availability flag on the roster.
-- Older installations without these flags retain their original live-only path.
do $$
begin
  if to_regprocedure('ro_guard.friends_before_history()') is null then
    alter function public.ro_friend_snapshot() rename to friends_before_history;
    alter function public.friends_before_history() set schema ro_guard;
    revoke all on function ro_guard.friends_before_history() from public,anon,authenticated;
  end if;
  if to_regprocedure('ro_guard.guild_before_history()') is null then
    alter function public.ro_guild_snapshot() rename to guild_before_history;
    alter function public.guild_before_history() set schema ro_guard;
    revoke all on function ro_guard.guild_before_history() from public,anon,authenticated;
  end if;
end;
$$;

create or replace function public.ro_friend_snapshot() returns jsonb
language sql stable security definer set search_path='' as $$
  with s as materialized (select ro_guard.friends_before_history() data)
  select jsonb_set(data,'{contacts}',coalesce((
    select jsonb_agg(case when t.id is not null then
      item || jsonb_build_object('whisper_id',t.id,'has_whispers',exists(
        select from ro_guard.whisper_messages where thread_id=t.id))
      else item end order by n)
    from jsonb_array_elements(data->'contacts') with ordinality rows(item,n)
    left join ro_guard.whisper_threads t on t.friendship=(item->>'request_id')::uuid
      and item->>'status'='friend' and auth.uid() in (t.player_a,t.player_b)
  ),'[]'::jsonb)) from s;
$$;

create or replace function public.ro_guild_snapshot() returns jsonb
language plpgsql security definer set search_path='' as $$
declare
  snapshot jsonb:=ro_guard.guild_before_history();
  me uuid:=(snapshot#>>'{guild,member_id}')::uuid;
  members jsonb;
begin
  if me is null then return snapshot; end if;
  select jsonb_agg(case when t.id is null then item else item ||
    jsonb_build_object('whisper_id',t.id,'has_whispers',exists(
      select from ro_guard.whisper_messages where thread_id=t.id)) end order by n)
    into members from jsonb_array_elements(snapshot#>'{guild,members}') with ordinality rows(item,n)
    join ro_guard.guild_members m on m.member_id=(item->>'member_id')::uuid
    left join ro_guard.whisper_threads t on t.guild_id=m.guild_id
      and t.player_a=least(auth.uid(),m.owner_id) and t.player_b=greatest(auth.uid(),m.owner_id);
  return jsonb_set(snapshot,'{guild,members}',members);
end;
$$;

-- A thread ID is never a bearer capability. Check active session, player and
-- current relationship for reads, even if the other player is now offline.
create or replace function public.ro_whisper_history(p_lease uuid,p_thread uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  actor uuid:=ro_guard.guild_actor();
begin
  if not exists(select from public.ro_cloud_leases where owner_id=actor and lease_id=p_lease)
    then return null; end if;
  perform from ro_guard.whisper_threads t where t.id=p_thread and actor in (t.player_a,t.player_b)
    and (exists(select from public.ro_game_friendships f
           where f.request_id=t.friendship and f.player_a=t.player_a and f.player_b=t.player_b
             and f.accepted_at is not null)
      or exists(select from ro_guard.guild_members a join ro_guard.guild_members b using(guild_id)
           where a.guild_id=t.guild_id and a.owner_id=t.player_a and b.owner_id=t.player_b))
    for share of t;
  if not found then return null; end if;
  return coalesce((select jsonb_agg(jsonb_build_object(
    'messageId',message_id,'mine',sender=actor,'text',body,'at',sent_at) order by id)
    from ro_guard.whisper_messages where thread_id=p_thread),'[]'::jsonb);
end;
$$;

-- The archive copy travels in a separate HTTPS RPC argument. Only the original
-- encrypted packet reaches Realtime. Both operations commit or roll back together.
create or replace function public.ro_whisper_send(
  p_lease uuid,p_request uuid,p_sender uuid,p_target uuid,p_packet jsonb,p_body text
) returns boolean language plpgsql security definer set search_path='' as $$
declare
  actor uuid:=ro_guard.guild_actor();
  thread uuid;
  mid uuid;
  posted boolean;
begin
  if actor is null or p_packet->>'kind' is distinct from 'message'
     or coalesce(p_packet->>'messageId','') !~* '^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$'
     or coalesce(p_packet->>'iv','') !~ '^[A-Za-z0-9_-]{16}$'
     or coalesce(p_packet->>'body','') !~ '^[A-Za-z0-9_-]+$'
     or length(p_packet->>'body') not between 24 and 1024
     or p_body is null or length(btrim(p_body)) not between 1 and 160 or length(p_body)>160
     or p_body ~ '[[:cntrl:]]' or p_body ~ U&'[\202A-\202E\2066-\2069]' then return false;
  end if;
  mid:=(p_packet->>'messageId')::uuid;
  if p_request is not null and p_sender is null and p_target is null then
    posted:=public.ro_friend_packet(p_lease,p_request,p_packet);
    if posted then
      select id into thread from ro_guard.whisper_threads
        where friendship=p_request and actor in (player_a,player_b) for update;
    end if;
  elsif p_request is null and p_sender<>p_target then
    posted:=public.ro_guild_whisper(p_lease,p_sender,p_target,p_packet);
    if posted then
      select t.id into thread from ro_guard.guild_members d join ro_guard.whisper_threads t
        on t.guild_id=d.guild_id and t.player_a=least(actor,d.owner_id)
        and t.player_b=greatest(actor,d.owner_id) where d.member_id=p_target for update of t;
    end if;
  end if;
  if posted is not true then return false; end if;
  -- Never commit a live delivery without its matching archive row.
  if thread is null then raise exception 'Whisper relationship changed' using errcode='PT409'; end if;
  perform ro_guard.charge(actor,'whisper',1,15,60);
  insert into ro_guard.whisper_messages(thread_id,sender,message_id,body)
    values(thread,actor,mid,p_body);
  delete from ro_guard.whisper_messages where thread_id=thread and id <= (
    select id from ro_guard.whisper_messages where thread_id=thread order by id desc offset 100 limit 1);
  return true;
exception when unique_violation then
  -- The exception rolls back the duplicate Realtime send as well.
  return false;
end;
$$;

revoke all on function public.ro_friend_snapshot(),public.ro_guild_snapshot(),
  public.ro_whisper_history(uuid,uuid),public.ro_whisper_send(uuid,uuid,uuid,uuid,jsonb,text)
  from public,anon,authenticated;
grant execute on function public.ro_friend_snapshot(),public.ro_guild_snapshot(),
  public.ro_whisper_history(uuid,uuid),public.ro_whisper_send(uuid,uuid,uuid,uuid,jsonb,text)
  to authenticated;
notify pgrst,'reload schema';
commit;
