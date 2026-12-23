// Run the real migrations and both players' RPCs on a disposable Unix socket.
// The browser fixture only replaces the Supabase transport and email login.
import {promisify} from "node:util";
import {execFile,execFileSync} from "node:child_process";
import {mkdtempSync,rmSync} from "node:fs";
import {randomUUID} from "node:crypto";
import assert from "node:assert/strict";

export function guildDatabase(accounts,channels,reviewer,warAdmin) {
  const folder = mkdtempSync("/tmp/ro-guild-test-");
  const run = (name,args,input) => execFileSync(name,args,{encoding:"utf8",input,stdio:"pipe"});
  const options = ["-XqAt","-v","ON_ERROR_STOP=1","-h",folder,"-U","postgres","-d","postgres"];
  const pg = (input,...args) => run("psql",[...options,...args],input).trim();
  const ctl = (...args)=>run("pg_ctl",["-D",folder+"/pg",...args]);
  let started=false;
  const close=()=>{
    if (started) ctl("-m","fast","stop");
    rmSync(folder,{recursive:true,force:true});
  };
  const sessions=new Map();
  function setHandle(account,handle) {
    pg("insert into public.ro_player_profiles(owner_id,handle,display_name) values(:'id',:'handle',nullif(:'name',''));",
      "-v","id="+account.id,"-v","handle="+handle,"-v","name="+(account.display_name??""));
  }
  try {
    run("initdb",["-D",folder+"/pg","-U","postgres","-E","UTF8","--no-locale","--auth-local=trust","--auth-host=reject"]);
    ctl("-o","-k "+folder+" -h ''","-l",folder+"/pg.log","start");
    started=true;
    pg("", "-f","tests/fixtures/guild-auth.sql");
    for(const name of ["cloud-save","player-profiles","friends","cloud-save-protection","cloud-handoff","game-security","town-friends","friend-presence","guilds","guild-war","guild-emblems","guild-emblems-webp","guild-emblem-admin","guild-war-admin","guild-levels","guild-members","guild-war-merit","chat-history"]) {
      pg("","-f","server/"+name+".sql");
    }
    pg("","-f","tests/guild-level-curve.sql"); // Seeds legacy guilds and applies the curve migration.
    pg("","-f","server/guild-research.sql");
    pg("","-f","server/guild-directory.sql");
    pg("","-f","server/guild-request-names.sql");
    pg("","-f","server/guild-application-chat.sql");
    pg("","-f","server/guild-last-online.sql");
    pg("","-f","server/guild-rename.sql");
    pg("","-f","server/guild-admin-overview.sql");
    pg("","-f","tests/guilds.sql");
    pg("","-f","tests/guild-directory.sql");
    pg("","-f","tests/guild-emblem-admin.sql");
    pg("","-f","tests/guild-war-admin.sql");
    pg("","-f","tests/guild-admin-overview.sql");
    pg("","-f","tests/guild-levels.sql");
    pg("","-f","tests/guild-research.sql");
    pg("","-f","tests/guild-members.sql");
    pg("","-f","tests/guild-application-chat.sql");
    pg("","-f","tests/guild-rename.sql");
    pg("","-f","tests/chat-history.sql");
    for(const a of accounts) {
      sessions.set(a,{sub:a.id,session_id:randomUUID()});
      pg("insert into auth.users(id) values (:'id');","-v","id="+a.id);
      if (a.handle) setHandle(a,a.handle);
    }
    if(warAdmin)pg("insert into ro_guard.guild_war_admins values(:'id');","-v","id="+warAdmin.id);
    if(reviewer)pg("insert into ro_guard.guild_emblem_reviewers values(:'id');","-v","id="+reviewer.id);
  } catch(error) { close(); throw error; }
  const calls = {
    ro_cloud_claim:"ro_cloud_claim((j->>'p_device')::uuid)",
    ro_friend_presence:"ro_friend_presence((j->>'p_lease')::uuid,(j->>'p_peer')::uuid,j->>'p_key',j->>'p_place',j->>'p_name',nullif(j->'p_look','null'::jsonb))",
    ro_friend_snapshot:"ro_friend_snapshot()",
    ro_friend_packet:"ro_friend_packet((j->>'p_lease')::uuid,(j->>'p_request')::uuid,j->'p_packet')",
    ro_whisper_history:"ro_whisper_history((j->>'p_lease')::uuid,(j->>'p_thread')::uuid)",
    ro_whisper_send:"ro_whisper_send((j->>'p_lease')::uuid,(j->>'p_request')::uuid,(j->>'p_sender')::uuid,(j->>'p_target')::uuid,j->'p_packet',j->>'p_body')",
    ro_guild_whisper:"ro_guild_whisper((j->>'p_lease')::uuid,(j->>'p_sender')::uuid,(j->>'p_target')::uuid,j->'p_packet')",
    ro_guild_application_packet:"ro_guild_application_packet((j->>'p_lease')::uuid,(j->>'p_application')::uuid,(j->>'p_reviewer')::uuid,j->'p_packet')",
    ro_town_friend:"ro_town_friend((j->>'p_peer')::uuid,(j->>'p_contact')::uuid,false)",
    ro_town_contact:"ro_town_contact((j->>'p_peer')::uuid, coalesce((j->>'p_leave')::boolean,false))",
    ro_guild_action:"ro_guild_action(j->>'p_action',j->'p_data')",
    ro_guild_war_pass:"ro_guild_war_pass()",
    ro_war_admin_identity:"ro_war_admin_identity()",
    ro_war_admin_pass:"ro_war_admin_pass()",
    ro_guild_snapshot:"ro_guild_snapshot()",
    ro_guild_admin_list:"ro_guild_admin_list(j->>'p_search',j->>'p_sort',(j->>'p_page')::int)",
    ro_guild_admin_detail:"ro_guild_admin_detail((j->>'p_guild')::uuid)",
    ro_guild_directory:"ro_guild_directory(j->>'p_sort',(j->>'p_page')::int)",
    ro_emblem_admin_list:"ro_emblem_admin_list(j->>'p_view',j->>'p_search',(j->>'p_page')::int)",
    ro_emblem_admin_action:"ro_emblem_admin_action(j->>'p_action',(j->>'p_id')::uuid,j->>'p_reason')",
    ro_guild_emblems:"ro_guild_emblems(array(select jsonb_array_elements_text(j->'p_ids')::uuid))",
  };
  function rpc(name,account,args) {
    assert.ok(Object.hasOwn(calls,name));
    const json = pg("set role authenticated;set request.jwt.claims=:'claims';select coalesce(to_jsonb("+calls[name]+"),'null') from (select :'args'::jsonb j) x;",
      "-v","claims="+JSON.stringify(sessions.get(account)),"-v","args="+JSON.stringify(args??{}));
    if(name==="ro_guild_whisper" || name==="ro_whisper_send" || name==="ro_friend_packet" || name==="ro_guild_application_packet") {
      const rows=pg("delete from realtime.messages where event='friend' and payload->>'kind' in ('guild_whisper','packet','guild_application') returning to_jsonb(messages);");
      for(const line of rows.split("\n").filter(Boolean)) {
        const notice=JSON.parse(line);
        assert.equal(notice.private,true);
        assert.ok(!line.includes("同會密語"));
        if (args.p_body) assert.ok(!line.includes(args.p_body));
        channels.get(notice.topic.slice("ro-play:".length))?.("broadcast",{type:"broadcast",event:"friend",payload:notice.payload});
      }
    }
    if(name==="ro_guild_action" || name==="ro_emblem_admin_action")notifyGuilds();
    return JSON.parse(json);
  }
  function notifyGuilds(){
    const rows=pg("delete from realtime.messages where event='guild' returning to_jsonb(messages);");
    for(const line of rows.split("\n").filter(Boolean)){
      const notice = JSON.parse(line);
      assert.equal(notice.private,true);
      assert.deepEqual(Object.keys(notice.payload),["kind"]);
      channels.get(notice.topic.slice("ro-play:".length))?.("broadcast",{type:"broadcast",event:"guild",payload:notice.payload});
    }
  }
  async function raceLastSeat() {
    // Use two independent backends. Keep the transaction that wins open long
    // enough for the other acceptance to contend for the same guild row.
    const guild = randomUUID();
    const players = Array.from({length:13},()=>randomUUID());
    pg("insert into ro_guard.guilds(id,name,emblem) values(:'id','南門籌備隊',0);" +
      "insert into ro_guard.guild_roles values(:'id',0,'Master',true,true,true),(:'id',3,'Member',false,false,false);",
      "-v","id="+guild);
    const jobs=[];
    for (const [i,id] of players.entries()) {
      pg("insert into auth.users(id) values(:'id'); insert into public.ro_player_profiles(owner_id,handle) values(:'id',:'handle');",
        "-v","id="+id,"-v","handle=racer_"+i);
      if (i<11) {
        pg("insert into ro_guard.guild_members(owner_id,guild_id,rank) values(:'id',:'guild',:rank);",
          "-v","id="+id,"-v","guild="+guild,"-v","rank="+(i===0?0:3));
      } else {
        const request=pg("insert into ro_guard.guild_requests(guild_id,candidate,sponsor) select guild_id,:'id',member_id from ro_guard.guild_members where guild_id=:'guild' and rank=0 returning id;",
          "-v","id="+id,"-v","guild="+guild);
        const claims=JSON.stringify({sub:id,session_id:randomUUID()});
        jobs.push("begin;set local role authenticated;set local request.jwt.claims='"+claims+"';"+
          "do $$begin perform ro_cloud_claim(gen_random_uuid()); end$$;"+
          "select ro_guild_action('accept',jsonb_build_object('request','"+request+"'));select pg_sleep(0.2);commit;");
      }
    }
    const responses = await Promise.all(jobs.map(query=>promisify(execFile)("psql",[...options,"-c",query])));
    assert.deepEqual(responses.map(r=>r.stdout.trim()).sort(),["full","ok"]);
    assert.equal(pg("select count(*) from ro_guard.guild_members where guild_id=:'id';","-v","id="+guild),"12");
    // Two sessions for the same lease compete for the guild's only point.
    const claims=JSON.stringify({sub:players[0],session_id:randomUUID()});
    const member=pg("update ro_guard.guilds set xp=150 where id=:'guild';"+
      "set role authenticated;set request.jwt.claims=:'claims';do $$begin perform ro_cloud_claim(gen_random_uuid()); end$$;"+
      "select ro_guild_snapshot()#>>'{guild,member_id}';","-v","guild="+guild,"-v","claims="+claims);
    const spend=nodes=>Promise.all(nodes.map(node=>promisify(execFile)("psql",[...options,"-c",
      "begin;set local role authenticated;set local request.jwt.claims='"+claims+"';"+
      "select ro_guild_action('research',jsonb_build_object('member_id','"+member+"','rank',1,'node','"+node+"'));"+
      "select pg_sleep(0.2);commit;"])));
    const spends=await spend(["expand","recall"]);
    assert.deepEqual(spends.map(r=>r.stdout.trim()).sort(),["ok","research_no_points"]);
    assert.equal(pg("select points from ro_guard.guild_benefits where id=:'id';","-v","id="+guild),"0");
    // The two upgrades can coexist, but cannot spend the same last point.
    pg("update ro_guard.guilds set xp=350 where id=:'id';","-v","id="+guild);
    const lastPoint=await spend(["crystal_hp","crystal_regen"]);
    assert.deepEqual(lastPoint.map(r=>r.stdout.trim()).sort(),["ok","research_no_points"]);
    pg("update ro_guard.guilds set xp=1550 where id=:'id';","-v","id="+guild);
    const branches=await spend(["crystal_hp","crystal_regen"]);
    assert.deepEqual(branches.map(r=>r.stdout.trim()).sort(),["ok","research_learned"]);
    assert.equal(pg("select points from ro_guard.guild_benefits where id=:'id';","-v","id="+guild),"1");
    // Keep the 12-seat fixture full regardless of which upgrade won the race.
    pg("update ro_guard.guilds set research=array_replace(research,'expand','recall') where id=:'id';","-v","id="+guild);
    // Only one of two simultaneous submissions may start the guild's cooldown.
    const rename=()=>promisify(execFile)("psql",[...options,"-c",
      "begin;set local role authenticated;set local request.jwt.claims='"+claims+"';"+
      "select ro_guild_action('rename',jsonb_build_object('member_id','"+member+"','value','南門先鋒隊'));"+
      "select pg_sleep(0.2);commit;"]);
    const renames=await Promise.all([rename(),rename()]);
    assert.deepEqual(renames.map(r=>r.stdout.trim()).sort(),["ok","rename_cooldown"]);
    console.log("SQL authorization, chat history, concurrent seat, research, crystal upgrade and rename checks passed.");
  }
  const redeem=token=>JSON.parse(pg("set role anon;select coalesce(ro_redeem_guild_war_pass(:'token'),'null'::jsonb);","-v","token="+token));
  const redeemAdmin=token=>pg("set role anon;select ro_redeem_war_admin_pass(:'token'::uuid);","-v","token="+token);
  function reportProgress({guild,start,captures,kills,settled,winner=false}){
    // Synthetic NPC guilds in the browser fixture have no account records.
    if(!/^[0-9a-f-]{36}$/.test(guild))return;
    const key=randomUUID().replaceAll("-","").repeat(2);
    const fn=settled?"ro_guild_war_settle":"ro_guild_war_progress";
    const out=pg("insert into ro_guard.guild_war_sender(digest) values(sha256(convert_to(:'key','UTF8'))) "+
      "on conflict(singleton) do update set digest=excluded.digest;"+
      "set role anon;select public."+fn+"(:'key',:'guild',:start,:caps,:kills"+(settled?",:winner":"")+");",
      "-v","winner="+winner,
      "-v","guild="+guild,"-v","key="+key,"-v","start="+start,"-v","caps="+captures,"-v","kills="+kills);
    assert.equal(out,"ok");
    notifyGuilds();
  }
  function setOffline(account,offline) {
    return pg("update public.ro_cloud_leases set expires_at=now()+:'duration'::interval where owner_id=:'id' "+
      "returning to_char(expires_at at time zone 'Asia/Taipei','YYYY/MM/DD HH24:MI');",
      "-v","id="+account.id,"-v","duration="+(offline?"-1 second":"60 seconds"));
  }
  function warProgress(account,captures,kills){
    const {guild}=rpc("ro_guild_snapshot",account).guild.war_merit;
    reportProgress({guild,start:0,captures,kills,settled:true});
  }
  function befriend(a,b) {
    pg("insert into public.ro_game_friendships(player_a,player_b,requested_by,accepted_at) values(least(:'a'::uuid,:'b'::uuid),greatest(:'a'::uuid,:'b'::uuid),:'a',now())",
      "-v","a="+a.id,"-v","b="+b.id);
  }
  function fillGuild(account) {
    pg("insert into ro_guard.guild_messages(guild_id,sender,body) select guild_id,:'handle','line-'||n from ro_guard.guild_members,generate_series(1,100) n where owner_id=:'id' order by n",
      "-v","id="+account.id,"-v","handle="+account.handle);
  }
  // Exercise the unreleased summon only in this disposable database.
  function enableTestGuardian(){
    pg("create or replace function ro_guard.guild_guardian_open() returns boolean language sql stable set search_path='' as $$ select true $$;");
  }
  function addGuild(name,emblem,xp,size) {
    pg(`insert into ro_guard.guilds(id,name,emblem,xp) values(:'id',:'name',:emblem,:xp);
      insert into ro_guard.guild_roles values(:'id',0,'會長',true,true,true),(:'id',3,'會員',false,false,false);
      with accounts as (insert into auth.users(id) select gen_random_uuid() from generate_series(1,:size) returning id),
      profiles as (insert into public.ro_player_profiles(owner_id,handle)
        select id,'guild_'||:emblem||'_'||row_number() over () from accounts returning owner_id)
      insert into ro_guard.guild_members(owner_id,guild_id,rank)
        select owner_id,:'id',case when row_number() over ()=1 then 0 else 3 end from profiles;`,
      "-v","id="+randomUUID(),"-v","name="+name,"-v","emblem="+emblem,"-v","xp="+xp,"-v","size="+size);
  }
  return {rpc,close,enableTestGuardian,raceLastSeat,setHandle,setOffline,befriend,fillGuild,addGuild,redeem,redeemAdmin,reportProgress,warProgress};
}
