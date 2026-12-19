-- Apply once after guild-levels.sql. Keep existing guilds at the same level
-- and the same fraction of the way to the next one, including capped guilds.
begin;
set local lock_timeout='3s';

-- Cumulative XP at the start of each level, shared by the database and UI.
create function ro_guard.guild_xp_thresholds() returns integer[]
language sql immutable set search_path='' as $$
  select array[0,50,150,350,750,1550];
$$;
revoke all on function ro_guard.guild_xp_thresholds() from public,anon,authenticated;

alter table ro_guard.guilds drop constraint guilds_xp_check;
update ro_guard.guilds
  set xp=(ro_guard.guild_xp_thresholds())[level]+(xp%50)*(1 << (level-1))
  where level>1;
alter table ro_guard.guilds
  drop column level,
  add constraint guilds_xp_curve_check check (xp between 0 and (ro_guard.guild_xp_thresholds())[6]),
  add column level integer generated always as (width_bucket(xp,ro_guard.guild_xp_thresholds())) stored;

-- Keep the existing save validation, account limits, war deduplication and
-- grants. Only replace the old cap expressions, aborting on an unknown schema.
do $$
declare
  award text:=pg_get_functiondef('ro_guard.add_guild_xp(uuid,integer)'::regprocedure);
  expedition text:=pg_get_functiondef('ro_guard.guild_expedition_xp()'::regprocedure);
  war text:=pg_get_functiondef('public.ro_guild_war_progress(text,uuid,bigint,integer,integer)'::regprocedure);
  cap text:='(ro_guard.guild_xp_thresholds())[6]';
begin
  if strpos(award,'least(250,xp+points)')=0 or strpos(award,'xp<250')=0
    or strpos(expedition,'250-g.xp')=0 or strpos(expedition,'g.xp<250')=0
    or strpos(war,'xp<250')=0 then
    raise exception 'Unexpected guild XP rules. Check the installed guild-levels.sql migration.';
  end if;
  execute replace(replace(award,'least(250,xp+points)','least('||cap||',xp+points)'),'xp<250','level<6');
  execute replace(replace(expedition,'250-g.xp',cap||'-g.xp'),'g.xp<250','g.level<6');
  execute replace(war,'xp<250','level<6');
end;
$$;

-- guild-members.sql moves the original progress snapshot into ro_guard.
-- Extend that function in place so the roster, merit and chat wrappers work
-- whether they were installed before or after this migration.
do $$
declare
  src text:=pg_get_functiondef(coalesce(to_regprocedure('ro_guard.guild_snapshot_before_members()'),
    'public.ro_guild_snapshot()'::regprocedure));
  fields text:=$fields$'level',g.level,'xp',g.xp$fields$;
begin
  if strpos(src,fields)=0 then
    raise exception 'Unexpected guild level snapshot. Check the installed guild migrations.';
  end if;
  execute replace(src,fields,fields||$fields$,'xp_thresholds',ro_guard.guild_xp_thresholds()$fields$);
end;
$$;

notify pgrst,'reload schema';
commit;
