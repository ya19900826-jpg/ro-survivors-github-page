-- Apply after guild-members.sql. Use the candidate profile already joined by
-- the original snapshot, keeping its request visibility and ordering intact.
begin;
set local lock_timeout='3s';
do $$
declare
  src text:=pg_get_functiondef('ro_guard.ro_guild_snapshot()'::regprocedure);
  old_fields text:=$fields$'handle',p.handle,'application',q.sponsor is null$fields$;
  new_fields text:=$fields$'handle',p.handle,'display_name',p.display_name,'application',q.sponsor is null$fields$;
begin
  if strpos(src,new_fields)>0 then return; end if;
  if strpos(src,old_fields)=0 then
    raise exception 'Unknown guild request fields. Check the installed guilds.sql migration.';
  end if;
  execute replace(src,old_fields,new_fields);
end;
$$;
commit;
