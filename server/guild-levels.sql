-- Apply once after guild-emblem-admin.sql. Progress belongs to the guild,
-- independently of character backups, changes of leader and war resets.
-- Follow with guild-level-curve.sql for the doubling XP thresholds.
begin;
set local lock_timeout='3s';

alter table ro_guard.guilds
  add column xp integer not null default 0 check (xp between 0 and 250),
  add column level integer generated always as (1+xp/50) stored;

create table ro_guard.guild_checkins (
  owner_id uuid primary key references public.ro_player_profiles on delete cascade,
  day date not null
);
create table ro_guard.guild_win_totals (
  owner_id uuid primary key references auth.users(id) on delete cascade,
  wins bigint not null,
  credited_day date,
  credited_today smallint not null default 0 check(credited_today between 0 and 5)
);
create table ro_guard.guild_war_totals (
  guild_id uuid references ro_guard.guilds on delete cascade,
  started bigint not null,
  captures integer not null, kills integer not null,
  primary key(guild_id,started)
);
-- Only a digest is provisioned in the account database. A public game key
-- or a player session is never sufficient to publish combat results.
create table ro_guard.guild_war_sender (
  singleton boolean primary key default true check(singleton),
  digest bytea not null check(octet_length(digest)=32)
);
revoke all on ro_guard.guild_checkins,ro_guard.guild_win_totals,ro_guard.guild_war_totals,
  ro_guard.guild_war_sender from public,anon,authenticated;

create function ro_guard.add_guild_xp(gid uuid,points integer) returns void
language plpgsql set search_path='' as $$
declare recipient uuid;
begin
  update ro_guard.guilds set xp=least(250,xp+points)
    where id=gid and xp<250 and points>0;
  if not found then return; end if;
  for recipient in select owner_id from ro_guard.guild_members where guild_id=gid loop
    perform ro_guard.guild_notice(recipient,'progress');
  end loop;
end;
$$;
revoke all on function ro_guard.add_guild_xp(uuid,integer) from public,anon,authenticated;

-- Count new, synced expedition wins. Imports and old saves can move the
-- baseline but must never pay for the same victories a second time.
create function ro_guard.guild_expedition_xp() returns trigger
language plpgsql security definer set search_path='' as $$
declare
  current_stats jsonb:=new.save#>'{data,ro-survivors.achievements.v1}';
  prior_stats jsonb:=old.save#>'{data,ro-survivors.achievements.v1}';
  current_wins bigint; prior_wins bigint; best bigint; gained bigint; verified bigint; gid uuid;
  today date:=(statement_timestamp() at time zone 'Asia/Taipei')::date;
  used integer; points integer;
begin
  if current_stats->'wins' is not distinct from prior_stats->'wins' then return null; end if;
  if coalesce(current_stats->>'wins','0')!~'^[0-9]{1,10}$'
     or coalesce(prior_stats->>'wins','0')!~'^[0-9]{1,10}$' then return null; end if;
  current_wins:=coalesce((current_stats->>'wins')::bigint,0);
  prior_wins:=coalesce((prior_stats->>'wins')::bigint,0);
  select wins into best from ro_guard.guild_win_totals where owner_id=new.owner_id;
  gained:=current_wins-greatest(prior_wins,best);
  -- Always advance the lifetime baseline, even after the daily cap. Surplus
  -- wins cannot be replayed tomorrow or credited to another guild.
  insert into ro_guard.guild_win_totals(owner_id,wins) values(new.owner_id,greatest(current_wins,prior_wins))
    on conflict(owner_id) do update set wins=greatest(guild_win_totals.wins,excluded.wins)
    returning case when credited_day=today then credited_today when credited_day>today then 5 else 0 end into used;
  if tg_op='INSERT' or gained<=0 or used>=5 or current_setting('ro_guard.save_operation',true)='restore'
     or exists(select from ro_guard.replacements where owner_id=new.owner_id and revision=old.revision)
     or exists(select from public.ro_cloud_history where owner_id=new.owner_id and save->'data'=new.save->'data')
     then return null; end if;
  if coalesce(current_stats->>'runs','')!~'^[0-9]{1,10}$'
     or coalesce(prior_stats->>'runs','0')!~'^[0-9]{1,10}$' then return null; end if;
  if (current_stats->>'runs')::bigint < current_wins or
     (current_stats->>'runs')::bigint-coalesce((prior_stats->>'runs')::bigint,0)<gained then return null; end if;
  -- A rebuilt account summary alone is not a victory. Match it to new wins
  -- and completed runs in individual character records in the same commit.
  with records as (
    select n#>>'{record,wins}' wins,n#>>'{record,runs}' runs,
      coalesce(o#>>'{record,wins}','0') old_wins,coalesce(o#>>'{record,runs}','0') old_runs
    from jsonb_array_elements(new.save#>'{data,ro-survivors.characters.v1}') n
    left join jsonb_array_elements(old.save#>'{data,ro-survivors.characters.v1}') o
      on n->>'id'=o->>'id'
    where n->>'id'<>'dev'
  )
  select coalesce(sum(case when wins~'^[0-9]{1,10}$' and runs~'^[0-9]{1,10}$'
         and old_wins~'^[0-9]{1,10}$' and old_runs~'^[0-9]{1,10}$'
    then greatest(0,least(wins::bigint-old_wins::bigint,runs::bigint-old_runs::bigint))
    else 0 end),0) into verified from records;
  if verified<gained then return null; end if;
  select g.id,least(gained,5-used,250-g.xp)::integer into gid,points
    from ro_guard.guilds g join ro_guard.guild_members m on m.guild_id=g.id
    where m.owner_id=new.owner_id and g.xp<250 for update of g;
  if gid is not null and exists(select from ro_guard.guild_members where owner_id=new.owner_id and guild_id=gid) then
    update ro_guard.guild_win_totals set credited_day=today,credited_today=used+points where owner_id=new.owner_id;
    perform ro_guard.add_guild_xp(gid,points);
  end if;
  return null;
end;
$$;
revoke all on function ro_guard.guild_expedition_xp() from public,anon,authenticated;
create trigger guild_expedition_xp after insert or update of save on public.ro_cloud_saves
  for each row execute function ro_guard.guild_expedition_xp();

-- Report cumulative counts, never an arbitrary number of points. A retried
-- request or an older packet cannot pay again. Serialize with membership edits.
create function public.ro_guild_war_progress(p_secret text,p_guild uuid,p_start bigint,p_captures integer,p_kills integer)
returns text language plpgsql security definer set search_path='' as $$
declare prior ro_guard.guild_war_totals%rowtype;
begin
  if p_secret is null or length(p_secret)<>64 or not exists(
    select from ro_guard.guild_war_sender where digest=sha256(convert_to(p_secret,'UTF8'))
  ) then raise insufficient_privilege; end if;
  if (p_guild is not null and p_start>=0 and
      p_captures between 0 and 20000 and p_kills between 0 and 1000000) is not true then return 'invalid'; end if;
  perform from ro_guard.guilds where id=p_guild and xp<250 for update;
  if not found then return 'ok'; end if;
  select * into prior from ro_guard.guild_war_totals where guild_id=p_guild and started=p_start;
  insert into ro_guard.guild_war_totals values(p_guild,p_start,p_captures,p_kills)
    on conflict(guild_id,started) do update set captures=greatest(guild_war_totals.captures,excluded.captures),
      kills=greatest(guild_war_totals.kills,excluded.kills);
  perform ro_guard.add_guild_xp(p_guild,10*greatest(0,p_captures-coalesce(prior.captures,0))
                                     +greatest(0,p_kills-coalesce(prior.kills,0)));
  return 'ok';
end;
$$;
revoke all on function public.ro_guild_war_progress(text,uuid,bigint,integer,integer) from public,anon,authenticated;
grant execute on function public.ro_guild_war_progress(text,uuid,bigint,integer,integer) to anon;

-- Retain the existing audited submit/approval path. These wrappers run under
-- the caller's verified account and lease and serialize updates on the guild.
alter function public.ro_guild_action(text,jsonb) rename to guild_action_before_levels;
alter function public.guild_action_before_levels(text,jsonb) set schema ro_guard;
alter function public.ro_guild_snapshot() rename to guild_snapshot_before_levels;
alter function public.guild_snapshot_before_levels() set schema ro_guard;
revoke all on function ro_guard.guild_action_before_levels(text,jsonb),
  ro_guard.guild_snapshot_before_levels() from public,anon,authenticated;

create function public.ro_guild_action(p_action text,p_data jsonb) returns text
language plpgsql security definer set search_path='' as $$
declare
  actor uuid;
  gid uuid;
  grade integer;
  today date:=(statement_timestamp() at time zone 'Asia/Taipei')::date;
begin
  if p_action='create' and p_data->>'pixels' is not null then
    perform ro_guard.guild_actor();
    return 'level_required';
  end if;
  if p_action in ('check_in','emblem') then
    actor:=ro_guard.guild_actor();
    select g.id,g.level into gid,grade from ro_guard.guilds g join ro_guard.guild_members m on m.guild_id=g.id
      where m.owner_id=actor and m.member_id=(p_data->>'member_id')::uuid for update of g;
    if gid is null or not exists(select from ro_guard.guild_members
        where owner_id=actor and guild_id=gid and member_id=(p_data->>'member_id')::uuid) then return 'changed'; end if;
    if p_action='check_in' then
      if grade>=6 then return 'level_max'; end if;
      insert into ro_guard.guild_checkins values(actor,today)
        on conflict(owner_id) do update set day=excluded.day where guild_checkins.day<excluded.day;
      if not found then return 'checked_in'; end if;
      perform ro_guard.add_guild_xp(gid,5);
      return 'ok';
    end if;
    if grade<2 then
      if p_data->>'pixels' is not null then return 'level_required'; end if;
      -- Stock changes below Lv.2 must not remove a saved or pending custom image.
      return ro_guard.ro_guild_action(p_action,p_data);
    end if;
  end if;
  return ro_guard.guild_action_before_levels(p_action,p_data);
end;
$$;

create function public.ro_guild_snapshot() returns jsonb
language plpgsql security definer set search_path='' as $$
declare
  snapshot jsonb:=ro_guard.guild_snapshot_before_levels();
  member jsonb:=snapshot->'guild';
  progress jsonb;
  requests jsonb;
  today date:=(statement_timestamp() at time zone 'Asia/Taipei')::date;
begin
  select jsonb_build_object('level',g.level,'xp',g.xp,'checked_in',coalesce(c.day=today,false),
    'expeditions_today',case when w.credited_day=today then w.credited_today else 0 end)
    into progress from ro_guard.guild_members m join ro_guard.guilds g on g.id=m.guild_id
    left join ro_guard.guild_checkins c on c.owner_id=m.owner_id
    left join ro_guard.guild_win_totals w on w.owner_id=m.owner_id
    where m.member_id=(member->>'member_id')::uuid;
  if progress is not null then
    if (progress->>'level')::int<2 then
      member:=(member-'pixels'-'emblem_id'-'submission')||jsonb_build_object(
         'saved_emblem',member ? 'pixels','saved_submission',member ? 'submission');
    end if;
    snapshot:=jsonb_set(snapshot,'{guild}',member||progress);
  end if;
  select jsonb_agg(case when g.level>=2 then v else v-'pixels' end order by n)
    into requests from jsonb_array_elements(snapshot->'requests') with ordinality e(v,n)
    left join ro_guard.guild_requests q on q.id=(v->>'id')::uuid
    left join ro_guard.guilds g on g.id=q.guild_id;
  return snapshot || jsonb_build_object('custom_emblems',
    coalesce((progress->>'level')::integer>=2,false) and (snapshot->>'custom_emblems')::boolean,
    'requests',coalesce(requests,'[]'::jsonb));
end;
$$;
revoke all on function public.ro_guild_action(text,jsonb),public.ro_guild_snapshot() from public,anon,authenticated;
grant execute on function public.ro_guild_action(text,jsonb),public.ro_guild_snapshot() to authenticated;

create or replace function public.ro_guild_emblems(p_ids uuid[]) returns jsonb
language sql stable security definer set search_path='' as $$
  select coalesce(jsonb_object_agg(emblem_id,jsonb_build_object('name',name,'pixels',pixels)), '{}'::jsonb)
  from ro_guard.guilds where level>=2 and emblem_id=any(p_ids[1:100]);
$$;

create or replace function public.ro_redeem_guild_war_pass(p_token uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare
  entry jsonb:=ro_guard.ro_redeem_guild_war_pass(p_token);
  art text;
begin
  if entry is null then return null; end if;
  select pixels into art from ro_guard.guilds where id=(entry->>'guild')::uuid and level>=2;
  if art is null then return entry; end if;
  return entry||jsonb_build_object('pixels',art);
end;
$$;

-- The battle server refreshes active emblems every 30s. Hide locked
-- artwork there too, without rewriting any completed battle records.
create or replace function public.ro_guild_emblem_removals() returns jsonb
language sql stable security definer set search_path='' as $$
  select coalesce(jsonb_agg(fingerprint),'[]'::jsonb) from (
    select r.fingerprint from ro_guard.guild_emblem_removals r
    where not exists (
      select from ro_guard.guilds g where g.id=r.guild_id and g.level>=2 and g.pixels is not null
        and encode(sha256(convert_to(g.id::text||chr(31)||g.pixels,'UTF8')),'hex')=r.fingerprint
    )
    union
    select encode(sha256(convert_to(id::text||chr(31)||pixels,'UTF8')),'hex')
      from ro_guard.guilds where level<2 and pixels is not null
  ) hidden;
$$;
notify pgrst,'reload schema';
commit;
