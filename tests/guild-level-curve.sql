-- Disposable database only. Exercise the real upgrade for every legacy XP value.
create temp table legacy_guilds as
  select gen_random_uuid() id,n xp from generate_series(0,250) n;
insert into ro_guard.guilds(id,name,emblem,xp,merit_total,merit_available)
  select id,'Curve-'||xp,0,xp,99,27 from legacy_guilds;

\ir ../server/guild-level-curve.sql

begin;
set local plpgsql.check_asserts=on;
do $$
declare
  starts integer[]:=array[0,50,150,350,750,1550];
  gid uuid;
  grade integer;
begin
  assert not exists(
    select from legacy_guilds old left join ro_guard.guilds g using(id)
    where g.id is null or g.level<>1+old.xp/50 or g.merit_total<>99 or g.merit_available<>27
      or (g.level=6 and g.xp<>1550)
      or (g.level<6 and (g.xp-starts[g.level])*50<>(old.xp%50)*(starts[g.level+1]-starts[g.level]))
  ),'migration changed level, fractional progress or merit';

  select id into gid from legacy_guilds where xp=0;
  for grade in 2..6 loop
    update ro_guard.guilds set xp=starts[grade]-1 where id=gid;
    assert (select level from ro_guard.guilds where id=gid)=grade-1;
    perform ro_guard.add_guild_xp(gid,1);
    assert (select level from ro_guard.guilds where id=gid)=grade;
  end loop;
  begin
    update ro_guard.guilds set xp=1551 where id=gid;
    assert false,'XP above the cap accepted';
  exception when check_violation then null; end;
end;
$$;
delete from ro_guard.guilds where id in (select id from legacy_guilds);
commit;
