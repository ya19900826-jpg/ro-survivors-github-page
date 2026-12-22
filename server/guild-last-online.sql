-- Apply after guild-members.sql. Use the same play lease as the online dot.
begin;
set local lock_timeout='3s';

alter table ro_guard.guild_members add column if not exists last_online_at timestamptz;

-- A timed-out lease still has its end time. Only a release (or later
-- cleanup) needs to save it, so renewals never write to the guild roster.
create or replace function ro_guard.remember_guild_logout() returns trigger
language plpgsql set search_path='' as $$
begin
  update ro_guard.guild_members
    set last_online_at=least(old.expires_at,clock_timestamp())
    where owner_id=old.owner_id;
  return null;
end;
$$;
revoke all on function ro_guard.remember_guild_logout() from public,anon,authenticated;
create or replace trigger remember_guild_logout after delete on public.ro_cloud_leases
  for each row execute function ro_guard.remember_guild_logout();

-- Extend only the private roster query, which already joins the lease and
-- checks membership. Keep the outer snapshot functions and grants intact.
do $$
declare
  src text:=pg_get_functiondef('ro_guard.ro_guild_snapshot()'::regprocedure);
  old_fields text:=$fields$'online',coalesce(l.expires_at>clock_timestamp(),false)$fields$;
  new_fields text:=$fields$'online',coalesce(l.expires_at>statement_timestamp(),false),
      'last_online_at',case when l.expires_at>statement_timestamp() then null
        else date_trunc('minute',coalesce(l.expires_at,m.last_online_at)) end$fields$;
begin
  if strpos(src,new_fields)>0 then return; end if;
  if strpos(src,old_fields)=0 then
    raise exception 'Unknown guild roster fields. Check the installed guilds.sql migration.';
  end if;
  execute replace(src,old_fields,new_fields);
end;
$$;
commit;
