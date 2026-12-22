-- Apply after guild-research.sql. A null deadline includes existing guilds.
begin;
set local lock_timeout='3s';
alter table ro_guard.guilds add column if not exists rename_available_at timestamptz;

-- Extend the original action inside its membership check and guild row lock.
-- This shares creation's text filter, the lower(name) index and member notices.
do $$
declare
  src text:=pg_get_functiondef('ro_guard.ro_guild_action(text,jsonb)'::regprocedure);
  anchor text:=$key$when 'emblem' then$key$;
  branch text:=$action$when 'rename' then
        if me.rank<>0 then return 'denied'; end if;
        if jsonb_typeof(p_data->'value') is distinct from 'string' or char_length(val) not between 2 and 16
          then return 'invalid'; end if;
        if exists(select from ro_guard.guilds where id=gid and rename_available_at>clock_timestamp())
          then return 'rename_cooldown'; end if;
        begin
          update ro_guard.guilds set name=val,rename_available_at=clock_timestamp()+interval '120 hours'
            where id=gid and name<>val;
          if not found then return 'name_unchanged'; end if;
        exception when unique_violation then return 'name_taken';
        end;
        -- Pending applications and invitations also display the guild name.
        for recipient in select candidate from ro_guard.guild_requests where guild_id=gid loop
          perform ro_guard.guild_notice(recipient,p_action);
        end loop;
      $action$;
begin
  if strpos(src,branch)>0 then return; end if;
  if array_length(string_to_array(src,anchor),1)<>2 then
    raise exception 'Unknown guild action. Check the installed guilds.sql migration.';
  end if;
  execute replace(src,anchor,branch||anchor);
end;
$$;

-- Return null once the server allows renaming again. Clients on older
-- databases can distinguish a missing field from an available rename.
do $$
declare
  src text:=pg_get_functiondef('ro_guard.ro_guild_snapshot()'::regprocedure);
  anchor text:=$key$'notice',g.notice,$key$;
  field text:=$field$'rename_available_at',case when g.rename_available_at>clock_timestamp() then g.rename_available_at end,$field$;
begin
  if strpos(src,field)>0 then return; end if;
  if array_length(string_to_array(src,anchor),1)<>2 then
    raise exception 'Unknown guild snapshot. Check the installed guilds.sql migration.';
  end if;
  execute replace(src,anchor,anchor||field);
end;
$$;
commit;
