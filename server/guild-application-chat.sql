-- Apply after guild-research.sql and guild-request-names.sql.
begin;
set local lock_timeout='3s';

-- Remember who initiated a conversation, never the text or equipment.
-- A new application or a rejoining officer cannot inherit the old contact.
create table if not exists ro_guard.guild_application_contacts (
  application_id uuid references ro_guard.guild_requests(id) on delete cascade,
  reviewer_id uuid references ro_guard.guild_members(member_id) on delete cascade,
  can_reply boolean not null default false,
  inspect_until timestamptz,
  primary key(application_id,reviewer_id)
);
revoke all on ro_guard.guild_application_contacts from public,anon,authenticated;

do $$
begin
  if to_regprocedure('ro_guard.guild_before_applications()') is null then
    alter function public.ro_guild_snapshot() rename to guild_before_applications;
    alter function public.guild_before_applications() set schema ro_guard;
    revoke all on function ro_guard.guild_before_applications() from public,anon,authenticated;
  end if;
end;
$$;

create or replace function public.ro_guild_snapshot() returns jsonb
language plpgsql security definer set search_path='' as $$
declare
  snapshot jsonb:=ro_guard.guild_before_applications();
  me uuid:=(snapshot#>>'{guild,member_id}')::uuid;
  contacts jsonb;
begin
  if snapshot->'requests'='[]'::jsonb then return snapshot; end if;
  -- Use only requests visible in the original snapshot. Applicants see
  -- individual reviewers who messaged them, never a guild roster.
  select jsonb_agg(jsonb_build_object(
      'application_id',q.id,'reviewer_id',m.member_id,
      'handle',p.handle,'display_name',p.display_name,
      'presence',case when live.peer is not null then jsonb_build_object(
        'id',live.peer,'key',live.public_key,
        'name',case when me is not null then live.character_name end) end)
      order by n,m.member_id)
    into contacts
    from jsonb_array_elements(snapshot->'requests') with ordinality entries(item,n)
    join ro_guard.guild_requests q on q.id=(item->>'id')::uuid and q.sponsor is null
    join ro_guard.guild_members m on m.guild_id=q.guild_id
    join ro_guard.guild_roles r on r.guild_id=m.guild_id and r.rank=m.rank and r.invite
    join public.ro_player_profiles p on p.owner_id=case when me is null then m.owner_id else q.candidate end
    left join ro_guard.live_friends live on live.owner_id=p.owner_id
    where m.member_id=me or (me is null and q.candidate=auth.uid() and exists(
      select from ro_guard.guild_application_contacts c
      where c.application_id=q.id and c.reviewer_id=m.member_id and c.can_reply));
  return snapshot || jsonb_build_object('application_contacts',coalesce(contacts,'[]'::jsonb));
end;
$$;

create or replace function public.ro_guild_application_packet(
  p_lease uuid,p_application uuid,p_reviewer uuid,p_packet jsonb
) returns boolean language plpgsql security definer set search_path='' as $$
declare
  actor uuid:=ro_guard.guild_actor();
  kind text:=p_packet->>'kind';
  reviewing boolean;
  recipient uuid;
  payload jsonb;
begin
  if jsonb_typeof(p_packet) is distinct from 'object' or kind is null
    or kind not in ('message','ack','inspect','inspect-ack')
    or octet_length(p_packet::text)>(case when kind='inspect' then 51000 else 2048 end)
    or coalesce(p_packet->>'messageId','') !~* '^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$'
    or coalesce(p_packet->>'iv','') !~ '^[A-Za-z0-9_-]{16}$'
    or coalesce(p_packet->>'body','') !~ '^[A-Za-z0-9_-]+$' then return false; end if;

  select m.owner_id=actor,dest.owner_id,jsonb_build_object(
      'kind','guild_application','application_id',q.id,'reviewer_id',m.member_id,
      'reviewing',dest.owner_id=m.owner_id,'key',src.public_key,
      'name',case when kind='inspect' and actor=q.candidate then src.character_name end,
      'look',case when kind='inspect' and actor=q.candidate then src.appearance end,
      'packet',jsonb_build_object('kind',kind,'from',src.peer,'to',dest.peer,
        'messageId',p_packet->>'messageId','iv',p_packet->>'iv','body',p_packet->>'body'))
    into reviewing,recipient,payload
    from ro_guard.guild_requests q
    join ro_guard.guild_members m on m.guild_id=q.guild_id and m.member_id=p_reviewer
    join ro_guard.guild_roles r on r.guild_id=m.guild_id and r.rank=m.rank and r.invite
    join ro_guard.live_friends src on src.owner_id=actor and src.lease_id=p_lease
    join ro_guard.live_friends dest on dest.owner_id=case when actor=q.candidate then m.owner_id else q.candidate end
    where q.id=p_application and q.sponsor is null and actor in (m.owner_id,q.candidate)
      and src.peer::text=p_packet->>'from' and dest.peer::text=p_packet->>'to'
    for share of q,m,r;
  if not found then return false; end if;

  if reviewing and kind='message' then
    insert into ro_guard.guild_application_contacts(application_id,reviewer_id,can_reply)
      values(p_application,p_reviewer,true)
      on conflict(application_id,reviewer_id) do update set can_reply=true where not guild_application_contacts.can_reply;
  elsif reviewing and kind='inspect' then
    insert into ro_guard.guild_application_contacts(application_id,reviewer_id,inspect_until)
      values(p_application,p_reviewer,clock_timestamp()+interval '10 seconds')
      on conflict(application_id,reviewer_id) do update set inspect_until=excluded.inspect_until;
  elsif not exists(select from ro_guard.guild_application_contacts c
    where c.application_id=p_application and c.reviewer_id=p_reviewer
      and case when kind in ('inspect','inspect-ack') then c.inspect_until>clock_timestamp() else c.can_reply end)
  then return false; end if;
  if kind='message' then perform ro_guard.charge(actor,'whisper',1,15,60); end if;
  if kind='inspect' then perform ro_guard.charge(actor,'guild_inspect',1,10,30); end if;
  perform realtime.send(payload,'friend','ro-play:'||recipient::text,true);
  return true;
end;
$$;
revoke all on function public.ro_guild_snapshot(),public.ro_guild_application_packet(uuid,uuid,uuid,jsonb)
  from public,anon,authenticated;
grant execute on function public.ro_guild_snapshot(),public.ro_guild_application_packet(uuid,uuid,uuid,jsonb)
  to authenticated;
notify pgrst,'reload schema';
commit;
