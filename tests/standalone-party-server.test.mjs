import test from "node:test";
import assert from "node:assert/strict";
import {connect as connectSocket} from "node:net";
import {WebSocket} from "ws";
import {createPartyServer,partyOriginMatcher,PARTY_CLOSE} from "../server/party-server.mjs";
import {dockerGateway,partyClientAddress} from "../server/party-address.mjs";
import {createWorldBoss} from "../server/world-boss.mjs";
import {createWorldBossArena} from "../server/world-boss-arena.mjs";
import {PARTY_VERSION, RAID_TRIP} from "../ro-survivors-frontend-2026-12-02/standalone-party-protocol.js";

const profile=name=>({name:"玩家"+name,look:{job:"swordsman",gender:"m",hair:1,hairColor:0,cloth:0,equip:{weapon:1101}}});
test("production configuration fails closed on missing origins or invalid admission limits",()=>{
  assert.throws(()=>createPartyServer({maxRooms:NaN}),/MAX_ROOMS/);
  assert.throws(()=>createPartyServer({maxRooms:0}),/MAX_ROOMS/);
  assert.throws(()=>createPartyServer({allowLocal:false}),/ALLOWED_ORIGINS/);
});
test("allowed origins accept exact sites and one-label wildcards such as every GitHub Pages fork",async t=>{
  const allowed=partyOriginMatcher(["https://ro.philforge.com","https://*.github.io"]);
  for(const origin of ["https://ro.philforge.com","https://irons163.github.io","https://unknown-ai-game.github.io","https://Some-Player.github.io"])assert.equal(allowed(origin),true,origin);
  for(const origin of ["https://github.io","https://a.b.github.io","http://player.github.io","https://player.github.io.evil.example","https://evil-github.io","https://-bad.github.io","https://ro.philforge.com.evil.example",undefined,"null"])assert.equal(allowed(origin),false,String(origin));
  for(const entry of ["*","https://*","https://*.io","https://*.*.github.io","https://a*.github.io","https://ro.philforge.com/path"])assert.throws(()=>partyOriginMatcher([entry]),/ALLOWED_ORIGINS/,entry);
  // The wildcard also gates the real HTTP and WebSocket admission paths.
  const app=createPartyServer({origins:["https://*.github.io"],allowLocal:false}),base=await app.listen(0,"127.0.0.1");t.after(()=>app.close());
  const fork=await fetch(base+"/rooms",{method:"POST",headers:{origin:"https://player.github.io","content-type":"application/json"},body:JSON.stringify({v:PARTY_VERSION,profile:profile("甲")})});
  assert.equal(fork.status,201);assert.equal(fork.headers.get("access-control-allow-origin"),"https://player.github.io");
  const other=await fetch(base+"/rooms",{method:"POST",headers:{origin:"https://player.gitlab.io","content-type":"application/json"},body:JSON.stringify({v:PARTY_VERSION,profile:profile("乙")})});
  assert.equal(other.status,403);
});
async function request(base,path,value){const r=await fetch(base+path,{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({v:PARTY_VERSION,...value})});return {status:r.status,...await r.json()};}
async function connect(base,credentials,options={}){
  const ws=new WebSocket(base.replace(/^http/,"ws")+"/socket",{origin:"http://127.0.0.1",...options});
  const messages=[],waiters=[];
  ws.on("message",raw=>{const value=JSON.parse(raw);messages.push(value);for(const waiter of [...waiters])if(waiter.predicate(value)){waiters.splice(waiters.indexOf(waiter),1);clearTimeout(waiter.timer);waiter.resolve(value);}});
  const next=predicate=>new Promise((resolve,reject)=>{const waiter={predicate,resolve,timer:setTimeout(()=>reject(Error("Timed out waiting for room event")),3000)};waiters.push(waiter);});
  await new Promise((resolve,reject)=>{ws.once("open",resolve);ws.once("error",reject);});
  const welcome=next(m=>m.t==="welcome");ws.send(JSON.stringify({t:"hello",v:PARTY_VERSION,...credentials}));await welcome;
  return {ws,messages,next,send:value=>ws.send(JSON.stringify(value))};
}

test("town counts only live battle participants, including after reconnect and before returning from results",async t=>{
  const app=createPartyServer(),base=await app.listen();
  t.after(()=>app.close());
  const owner=await request(base,"/rooms",{profile:profile("甲")});
  const mate=await request(base,`/rooms/${owner.code}/join`,{profile:profile("乙")});
  const join=({code,mid,token})=>connect(base,{code,mid,token});
  const a=await join(owner),b=await join(mate);
  const response=await fetch(base+"/town/stream",{signal:AbortSignal.timeout(12000)});
  assert.equal(response.status,200);
  const reader=response.body.pipeThrough(new TextDecoderStream()).getReader();
  let buffer="";
  async function expectCount(expected){
    for(;;){
      while(!buffer.includes("\n\n")){
        const {done,value}=await reader.read();
        assert.equal(done,false);buffer+=value;
      }
      const end=buffer.indexOf("\n\n"),event=buffer.slice(0,end);
      buffer=buffer.slice(end+2);
      if(event.startsWith("retry:"))continue;
      assert.equal(event,`event: battle-count\ndata: ${expected}`);
      return;
    }
  }
  await expectCount(0);
  for(const [peer,mid] of [[a,1],[b,2]]){
    const ready=peer.next(m=>m.t==="room"&&m.room.members.some(x=>x.mid===mid&&x.ready));
    peer.send({t:"ready",ready:true});await ready;
  }
  const started=b.next(m=>m.t==="start");a.send({t:"start"});await started;
  const enter=async peer=>{const joined=peer.next(m=>m.t==="runWelcome");peer.send({t:"runReady"});await joined;};
  await enter(a);await expectCount(1);
  await enter(b);await expectCount(2);
  b.ws.close();await expectCount(1);
  const rejoined=await join(mate);await enter(rejoined);await expectCount(2);
  a.send({t:"run",d:{k:"over",win:true}});await expectCount(0);
  await reader.cancel();
});

test("health lists independent monitoring IDs, UTC creation times and fresh ages without invitation credentials",async t=>{
  const start=Date.parse("2026-12-09T00:00:00Z");let at=start;
  const app=createPartyServer({now:()=>at}),base=await app.listen();t.after(()=>app.close());
  const health=async()=>{const response=await fetch(base+"/health");assert.equal(response.headers.get("cache-control"),"no-store");return response.json();};
  const empty=await health();assert.equal(empty.rooms,0);assert.deepEqual(empty.roomDetails,[]);
  const first=await request(base,"/rooms",{profile:profile("監測甲")});
  const initial=(await health()).roomDetails[0];
  assert.equal(initial.id,first.room.id);
  assert.equal(typeof initial.id,"string");assert.ok(initial.id.length>6);assert.notEqual(initial.id,first.code);
  assert.deepEqual(Object.keys(initial).sort(),["ageSeconds","createdAt","id"]);
  assert.equal(initial.createdAt,new Date(start).toISOString());assert.equal(initial.ageSeconds,0);
  at+=4500;const second=await request(base,"/rooms",{profile:profile("監測乙")});at+=5500;
  const snapshot=await health();assert.equal(snapshot.rooms,2);assert.equal(snapshot.roomDetails.length,2);
  assert.deepEqual(snapshot.roomDetails[0],{...initial,ageSeconds:10});
  assert.notEqual(snapshot.roomDetails[1].id,initial.id);
  assert.equal(snapshot.roomDetails[1].createdAt,new Date(start+4500).toISOString());assert.equal(snapshot.roomDetails[1].ageSeconds,5);
  for(const detail of snapshot.roomDetails)assert.deepEqual(Object.keys(detail).sort(),["ageSeconds","createdAt","id"]);
  const serialized=JSON.stringify(snapshot);
  for(const secret of [first.token,second.token,first.room.members[0].name,second.room.members[0].name])assert.equal(serialized.includes(secret),false);
  assert.equal((await request(base,`/rooms/${initial.id}/join`,{profile:profile("不可用監測碼加入")})).status,404);
  at=start-1000;assert.ok((await health()).roomDetails.every(room=>room.ageSeconds===0),"clock corrections cannot produce negative ages");
});

test("a room keeps its monitoring identity through membership changes and disappears after the last leave",async t=>{
  const start=Date.parse("2026-12-09T00:00:00Z");let at=start;
  const app=createPartyServer({now:()=>at}),base=await app.listen();t.after(()=>app.close());
  const health=async()=> (await fetch(base+"/health")).json();
  const owner=await request(base,"/rooms",{profile:profile("監測隊長")});
  const a=await connect(base,{code:owner.code,mid:owner.mid,token:owner.token});
  const initial=(await health()).roomDetails[0];
  const joined=await request(base,`/rooms/${owner.code}/join`,{profile:profile("監測隊友")});
  assert.equal(joined.room.id,initial.id);
  const b=await connect(base,{code:joined.code,mid:joined.mid,token:joined.token});at+=3000;
  const handedOff=b.next(message=>message.t==="room"&&message.room.leader===joined.mid);a.send({t:"leave"});await handedOff;
  const remaining=await health();assert.equal(remaining.rooms,1);assert.deepEqual(remaining.roomDetails,[{...initial,ageSeconds:3}]);
  const left=new Promise(resolve=>b.ws.once("close",resolve));b.send({t:"leave"});await left;
  const empty=await health();assert.equal(empty.rooms,0);assert.deepEqual(empty.roomDetails,[]);
});

test("an Ant Hell target cannot launch after the world hunt ends while players ready up",async t=>{
  let now=Date.UTC(2026,11,14,4,29);
  const worldBoss=createWorldBoss({now:()=>now,times:"always",minutes:30});
  const app=createPartyServer({worldBoss}),base=await app.listen();t.after(()=>app.close());
  const owner=await request(base,"/rooms",{profile:profile("甲"),trip:{stage:"ant_nest",diff:{world:1}}});
  const mate=await request(base,`/rooms/${owner.code}/join`,{profile:profile("乙")});
  const join=({code,mid,token})=>connect(base,{code,mid,token});
  const leader=await join(owner),other=await join(mate);
  assert.equal(worldBoss.view().active,true);
  const ready=leader.next(m=>m.t==="room"&&m.room.members.every(x=>x.ready));
  leader.send({t:"ready",ready:true});other.send({t:"ready",ready:true});await ready;
  now+=120000;
  const error=leader.next(m=>m.t==="error");
  leader.send({t:"start"});
  assert.equal((await error).error,"world_boss_closed");
  assert.equal(other.messages.some(m=>m.t==="start"),false);
});

test("tank stance is only advertised for a ready raider, never for ordinary Glast Heim",async t=>{
  const app=createPartyServer(),base=await app.listen();t.after(()=>app.close());
  const {code,mid,token}=await request(base,"/rooms",{profile:profile("甲"),trip:RAID_TRIP});
  const leader=await connect(base,{code,mid,token});
  async function update(packet){
    const reply=leader.next(m=>m.t==="room" && (packet.t==="trip"
      ? m.room.trip.stage===packet.trip.stage
      : m.room.members[0].ready===packet.ready));
    leader.send(packet);
    return (await reply).room.members[0];
  }
  const tank={t:"ready",ready:true,raidTank:true};
  assert.equal((await update(tank)).raidTank,true);
  assert.equal((await update({t:"ready",ready:false})).raidTank,undefined);
  assert.equal((await update(tank)).raidTank,true);
  const normal=await update({t:"trip",trip:{stage:"glast_heim",diff:RAID_TRIP.diff}});
  assert.equal(normal.ready,false);
  assert.equal(normal.raidTank,undefined);
  assert.equal((await update(tank)).raidTank,undefined);
  await update({t:"trip",trip:RAID_TRIP});
  assert.equal((await update({t:"ready",ready:true})).raidTank,undefined);
});

test("a ready solo leader can start the raid but not an ordinary expedition",async t=>{
  const app=createPartyServer(),base=await app.listen();t.after(()=>app.close());
  const {code,mid,token}=await request(base,"/rooms",{profile:profile("甲")});
  const leader=await connect(base,{code,mid,token});
  async function send(packet,expect){
    const reply=leader.next(expect);
    leader.send(packet);
    return reply;
  }
  const ready=()=>send({t:"ready",ready:true},m=>m.t==="room"&&m.room.members[0].ready);
  const refused=()=>send({t:"start"},m=>m.t==="error");
  await ready();
  assert.equal((await refused()).error,"not_ready");
  await send({t:"trip",trip:RAID_TRIP},m=>m.t==="room"&&m.room.trip.stage===RAID_TRIP.stage);
  assert.equal((await refused()).error,"not_ready");
  await ready();
  const {room}=await send({t:"start"},m=>m.t==="start");
  assert.equal(room.members.length,1);
  assert.deepEqual(room.trip,RAID_TRIP);
});

test("a raid opens two extra seats and cannot carry them into an ordinary expedition",async t=>{
  const app=createPartyServer(),base=await app.listen();t.after(()=>app.close());
  const {code,mid,token}=await request(base,"/rooms",{profile:profile("甲")});
  const leader=await connect(base,{code,mid,token});
  const join=name=>request(base,`/rooms/${code}/join`,{profile:profile(name)});
  await join("乙");await join("丙");
  assert.equal((await join("丁")).error,"full");
  const changed=leader.next(m=>m.t==="room"&&m.room.trip.stage===RAID_TRIP.stage);
  leader.send({t:"trip",trip:RAID_TRIP});
  await changed;
  assert.equal((await join("丁")).room.members.length,4);
  const normal={stage:"glast_heim",diff:RAID_TRIP.diff};
  const rejected=leader.next(m=>m.t==="error");
  leader.send({t:"trip",trip:normal});
  assert.equal((await rejected).error,"party_too_large");
  const fifth=await join("戊");
  assert.equal(fifth.room.members.length,5);
  assert.deepEqual(fifth.room.trip,RAID_TRIP);
  assert.equal((await join("己")).error,"full");
});

test("a party can form at Glast Heim and change to Geffen Dungeon with challenges",async t=>{
  const app=createPartyServer(),base=await app.listen();t.after(()=>app.close());
  const diff={count:1,damage:1,hp:1,speed:1,events:1,pace:1};
  const trip={stage:"glast_heim",diff};
  const owner=await request(base,"/rooms",{profile:profile("甲"),trip});
  assert.equal(owner.status,201);
  assert.deepEqual(owner.room.trip,trip);
  const leader=await connect(base,{code:owner.code,mid:owner.mid,token:owner.token});
  const changed=leader.next(m=>m.t==="room"&&m.room.trip.stage==="geffen_dungeon");
  const next={stage:"geffen_dungeon",diff:{...diff,pace:3,bossUp:1}};
  leader.send({t:"trip",trip:next});
  assert.deepEqual((await changed).room.trip,next);
});

test("three-player room enforces admission, ready state, host authority and live host handoff",async t=>{
  const app=createPartyServer(),base=await app.listen();t.after(()=>app.close());
  const owner=await request(base,"/rooms",{profile:profile("甲")});assert.equal(owner.status,201);
  // Only handshake fields belong on the socket; tokens never appear in a room snapshot.
  const clean=c=>({code:c.code,mid:c.mid,token:c.token});
  const a=await connect(base,clean(owner));
  const second=await request(base,`/rooms/${owner.code}/join`,{profile:profile("乙")});
  const b=await connect(base,clean(second));
  const third=await request(base,`/rooms/${owner.code}/join`,{profile:profile("丙")});
  const c=await connect(base,clean(third));
  assert.equal((await request(base,`/rooms/${owner.code}/join`,{profile:profile("第四人")})).error,"full");
  assert.equal(JSON.stringify(a.messages).includes(owner.token),false);
  // Only the leader changes the trip; a change clears everyone's readiness.
  let error=b.next(m=>m.t==="error");b.send({t:"trip",trip:{stage:"sewer",diff:{count:1,damage:1,hp:1,speed:1,events:1}}});assert.equal((await error).error,"leader_only");
  error=a.next(m=>m.t==="error");a.send({t:"trip",trip:{stage:"sunken_story",diff:{count:1,damage:1,hp:1,speed:1,events:1}}});assert.equal((await error).error,"bad_trip");
  {const ready=b.next(m=>m.t==="room"&&m.room.members.find(x=>x.mid===2).ready);b.send({t:"ready",ready:true});await ready;}
  const moved=c.next(m=>m.t==="room"&&m.room.trip.stage==="sewer");a.send({t:"trip",trip:{stage:"sewer",diff:{count:2,damage:1,hp:1.5,speed:1,events:1}}});
  const room=(await moved).room;assert.deepEqual(room.trip,{stage:"sewer",diff:{count:2,damage:1,hp:1.5,speed:1,events:1,pace:1}});
  assert.equal(room.members.some(member=>member.ready),false);
  error=a.next(m=>m.t==="error");a.send({t:"start"});assert.equal((await error).error,"not_ready");
  error=b.next(m=>m.t==="error");b.send({t:"start"});assert.equal((await error).error,"leader_only");
  for(const peer of [a,b,c]){const ready=peer.next(m=>m.t==="room"&&m.room.members.find(x=>x.mid===(peer===a?1:peer===b?2:3)).ready);peer.send({t:"ready",ready:true});await ready;}
  const started=a.next(m=>m.t==="start");a.send({t:"start"});await started;
  assert.equal((await request(base,`/rooms/${owner.code}/join`,{profile:profile("遲到")})).error,"started");
  for(const peer of [a,b,c]){const joined=peer.next(m=>m.t==="runWelcome");peer.send({t:"runReady"});await joined;}
  const mobs={k:"mobs",n:[[1,"poring",0,100,100,100,100]],u:[[1,100,100,100,0,1,0,0]],d:[],g:[],pn:[],pg:[],e:[1,0,10,0,0,0,0],tu:900};
  let forwarded=c.next(m=>m.t==="run"&&m.d.k==="mobs");a.send({t:"run",d:mobs});assert.equal((await forwarded).from,1);
  error=b.next(m=>m.t==="error");b.send({t:"run",d:mobs});assert.equal((await error).error,"host_only");
  forwarded=c.next(m=>m.t==="run"&&m.d.k==="me");b.send({t:"run",from:1,d:{k:"me",x:100,y:100,f:0,hp:50,mhp:100}});assert.equal((await forwarded).from,2,"sender IDs come from authenticated sockets");
  assert.equal(c.messages.filter(m=>m.t==="run"&&m.d.k==="mobs").length,1);
  error=b.next(m=>m.t==="error");b.send({t:"run",d:{k:"mobs",n:null,u:[],d:[],g:[]}});assert.equal((await error).error,"invalid_battle_data");
  const host=b.next(m=>m.t==="runHost");a.ws.close();assert.equal((await host).mid,2);
  forwarded=c.next(m=>m.t==="run"&&m.d.k==="mobs");b.send({t:"run",d:mobs});assert.equal((await forwarded).from,2);
  const finished=c.next(m=>m.t==="run"&&m.d.k==="over");b.send({t:"run",d:{k:"over",win:true}});assert.equal((await finished).d.win,true);
  const barrier=b.next(m=>m.t==="pong");b.send({t:"run",d:{k:"over",win:true}});b.send({t:"ping",at:1});await barrier;
  assert.equal(c.messages.filter(m=>m.t==="run"&&m.d.k==="over").length,1,"finished rooms cannot settle twice");
});

test("room service rejects untrusted origins and malformed profiles and bounds room capacity",async t=>{
  const app=createPartyServer({maxRooms:1}),base=await app.listen();t.after(()=>app.close());
  const denied=await fetch(base+"/rooms",{method:"POST",headers:{origin:"https://untrusted.invalid","content-type":"application/json"},body:JSON.stringify({profile:profile("甲")})});assert.equal(denied.status,403);
  assert.equal((await request(base,"/rooms",{profile:{name:"甲",look:{job:"../../x",gender:"m"}}})).status,400);
  assert.equal((await request(base,"/rooms",{profile:profile("甲")})).status,201);
  assert.equal((await request(base,"/rooms",{profile:profile("乙")})).error,"capacity");
});

test("a malformed UTF-8 token cannot crash the room service or impersonate a member",async t=>{
  const app=createPartyServer(),base=await app.listen();t.after(()=>app.close());
  const owner=await request(base,"/rooms",{profile:profile("甲")});
  const attacker=new WebSocket(base.replace(/^http/,"ws")+"/socket",{origin:"http://127.0.0.1"});
  attacker.on("error",()=>{});
  await new Promise(resolve=>attacker.once("open",resolve));
  const rejected=new Promise(resolve=>attacker.once("close",resolve));
  attacker.send(JSON.stringify({t:"hello",v:PARTY_VERSION,code:owner.code,mid:owner.mid,token:"é".repeat(32)}));
  assert.equal(await rejected,1008);
  assert.equal((await (await fetch(base+"/health")).json()).ok,true);
  const real=await connect(base,{code:owner.code,mid:owner.mid,token:owner.token});
  assert.equal(real.messages[0].me,owner.mid);
});

test("authenticated reconnect fences a half-open socket and retains one player slot",async t=>{
  const app=createPartyServer(),base=await app.listen();t.after(()=>app.close());
  const owner=await request(base,"/rooms",{profile:profile("甲")}),credentials={code:owner.code,mid:owner.mid,token:owner.token};
  const first=await connect(base,credentials);
  const fenced=new Promise(resolve=>first.ws.once("close",resolve));
  const replacement=await connect(base,credentials);
  assert.equal(await fenced,4001);
  assert.equal(replacement.messages[0].me,owner.mid);
  assert.equal(replacement.messages[0].room.members.length,1);
  const pong=replacement.next(message=>message.t==="pong");replacement.send({t:"ping",at:1});assert.equal((await pong).at,1);
});

test("shared loot reaches every member, replays after disconnect, and rejects non-host awards",async t=>{
  const app=createPartyServer(),base=await app.listen();t.after(()=>app.close());
  const owner=await request(base,"/rooms",{profile:profile("甲")});
  const credentials=[owner,await request(base,`/rooms/${owner.code}/join`,{profile:profile("乙")}),await request(base,`/rooms/${owner.code}/join`,{profile:profile("丙")})];
  const peers=[];
  for(const member of credentials)peers.push(await connect(base,{code:member.code,mid:member.mid,token:member.token}));
  for(const peer of peers){const ready=peer.next(m=>m.t==="room"&&m.room.members.find(x=>x.mid===peers.indexOf(peer)+1).ready);peer.send({t:"ready",ready:true});await ready;}
  const started=peers[0].next(m=>m.t==="start");peers[0].send({t:"start"});await started;
  for(const peer of peers){const joined=peer.next(m=>m.t==="runWelcome");peer.send({t:"runReady"});await joined;}
  const loot={id:"shared-loot-test-0001",kind:"loot",ref:1101,value:0,quality:0,src:"poring"};
  let error=peers[1].next(m=>m.t==="error");peers[1].send({t:"loot",d:loot});assert.equal((await error).error,"host_only");
  const receipts=peers.map(peer=>peer.next(m=>m.t==="loot"));peers[0].send({t:"loot",d:loot});
  for(const receipt of await Promise.all(receipts))assert.deepEqual(receipt.d,loot);
  const gone=peers[0].next(m=>m.t==="runLeave");peers[2].ws.close();await gone;
  const card={id:"shared-loot-test-0002",kind:"card",ref:4001,value:0,quality:0};
  const second=peers[0].next(m=>m.t==="loot"&&m.d.id===card.id);peers[0].send({t:"loot",d:card});await second;
  const c=credentials[2],rejoined=await connect(base,{code:c.code,mid:c.mid,token:c.token});
  const replay=rejoined.next(m=>m.t==="loot"&&m.d.id===card.id);rejoined.send({t:"runReady"});await replay;
  assert.deepEqual(rejoined.messages.filter(m=>m.t==="loot").map(m=>m.d.id),[loot.id,card.id]);
  error=peers[0].next(m=>m.t==="error");peers[0].send({t:"loot",d:{...loot,ref:1102}});assert.equal((await error).error,"invalid_loot");
  error=peers[0].next(m=>m.t==="error");peers[0].send({t:"run",d:{k:"roll",id:1,ref:1101,quality:0,kind:"loot",secs:20}});assert.equal((await error).error,"invalid_battle_data");
});

test("cached legacy clients cannot mix rules with updated parties",async t=>{
  const app=createPartyServer(),base=await app.listen();t.after(()=>app.close());
  const legacy=await request(base,"/rooms",{v:1,profile:profile("舊版")});assert.equal(legacy.v,1);
  assert.equal((await request(base,`/rooms/${legacy.code}/join`,{profile:profile("新版")})).error,"upgrade_required");
  const current=await request(base,"/rooms",{profile:profile("新版")});assert.equal(current.v,PARTY_VERSION);
  assert.equal((await request(base,`/rooms/${current.code}/join`,{v:1,profile:profile("舊版")})).error,"upgrade_required");
});

test("a finished room returns to the lobby for the same team, and a running room cannot",async t=>{
  const app=createPartyServer(),base=await app.listen();t.after(()=>app.close());
  const clean=c=>({code:c.code,mid:c.mid,token:c.token});
  const owner=await request(base,"/rooms",{profile:profile("甲")}),second=await request(base,`/rooms/${owner.code}/join`,{profile:profile("乙")});
  const a=await connect(base,clean(owner)),b=await connect(base,clean(second));
  const monitorBefore=(await (await fetch(base+"/health")).json()).roomDetails.find(room=>room.id===owner.room.id);
  assert.ok(monitorBefore);
  assert.equal(a.messages.find(m=>m.t==="welcome").again,true);
  for(const [peer,mid] of [[a,1],[b,2]]){const ready=peer.next(m=>m.t==="room"&&m.room.members.find(x=>x.mid===mid).ready);peer.send({t:"ready",ready:true});await ready;}
  const started=b.next(m=>m.t==="start");a.send({t:"start"});const firstRun=(await started).room.run;
  for(const peer of [a,b]){const joined=peer.next(m=>m.t==="runWelcome");peer.send({t:"runReady"});await joined;}
  let error=b.next(m=>m.t==="error");b.send({t:"lobby"});assert.equal((await error).error,"not_finished");
  const finished=b.next(m=>m.t==="room"&&m.room.phase==="finished");a.send({t:"run",d:{k:"over",win:false}});await finished;
  const lobby=b.next(m=>m.t==="room"&&m.room.phase==="lobby");a.send({t:"lobby"});
  const room=(await lobby).room;
  const monitorAfter=(await (await fetch(base+"/health")).json()).roomDetails.find(value=>value.id===room.id);
  assert.equal(room.id,owner.room.id);assert.equal(monitorAfter.createdAt,monitorBefore.createdAt);
  assert.ok(monitorAfter.ageSeconds>=monitorBefore.ageSeconds,"returning to the lobby does not restart the room age");
  assert.equal(room.run,null);assert.equal(room.leader,1);assert.deepEqual(room.members.map(m=>[m.mid,m.ready]),[[1,false],[2,false]]);
  // The other member returning later is harmless, and the free slot reopens.
  const again=a.next(m=>m.t==="room"&&m.room.phase==="lobby");b.send({t:"lobby"});await again;
  assert.equal((await request(base,`/rooms/${owner.code}/join`,{profile:profile("丙")})).status,201);
  for(const [peer,mid] of [[a,1],[b,2]]){const ready=peer.next(m=>m.t==="room"&&m.room.members.find(x=>x.mid===mid).ready);peer.send({t:"ready",ready:true});await ready;}
  error=a.next(m=>m.t==="error");a.send({t:"start"});assert.equal((await error).error,"not_ready","the newcomer is not ready yet");
});

test("a host whose tab goes to the background hands the battle to a foreground teammate",async t=>{
  const app=createPartyServer(),base=await app.listen();t.after(()=>app.close());
  const owner=await request(base,"/rooms",{profile:profile("甲")});
  const credentials=[owner,await request(base,`/rooms/${owner.code}/join`,{profile:profile("乙")}),await request(base,`/rooms/${owner.code}/join`,{profile:profile("丙")})];
  const peers=[];
  for(const member of credentials)peers.push(await connect(base,{code:member.code,mid:member.mid,token:member.token}));
  assert.equal(peers[0].messages[0].away,true,"welcome advertises foreground reports");
  for(const peer of peers){const ready=peer.next(m=>m.t==="room"&&m.room.members.find(x=>x.mid===peers.indexOf(peer)+1).ready);peer.send({t:"ready",ready:true});await ready;}
  const started=peers[0].next(m=>m.t==="start");peers[0].send({t:"start"});await started;
  for(const peer of peers){const joined=peer.next(m=>m.t==="runWelcome");peer.send({t:"runReady"});await joined;}
  const [a,b,c]=peers;
  const barrier=async peer=>{const pong=peer.next(m=>m.t==="pong");peer.send({t:"ping",at:1});await pong;};
  // A background teammate is skipped when picking the next host.
  b.send({t:"away",away:true});await barrier(b);
  let host=a.next(m=>m.t==="runHost");a.send({t:"away",away:true});
  assert.deepEqual(await host,{t:"runHost",mid:3,why:"away"});
  const mobs={k:"mobs",n:[],u:[],d:[],g:[]};
  let error=a.next(m=>m.t==="error");a.send({t:"run",d:mobs});assert.equal((await error).error,"host_only");
  // Coming back does not take the battle back, so the host does not flap.
  a.send({t:"away",away:false});await barrier(a);
  const forwarded=a.next(m=>m.t==="run"&&m.d.k==="mobs");c.send({t:"run",d:mobs});assert.equal((await forwarded).from,3);
  // When everyone else is in the background too, the host keeps the battle until someone returns.
  a.send({t:"away",away:true});await barrier(a);
  c.send({t:"away",away:true});await barrier(c);
  assert.equal(c.messages.filter(m=>m.t==="runHost").length,1);
  host=c.next(m=>m.t==="runHost");b.send({t:"away",away:false});
  assert.deepEqual(await host,{t:"runHost",mid:2,why:"away"});
  // A disconnect also prefers a foreground teammate over a background one.
  a.send({t:"away",away:false});c.send({t:"away",away:true});await barrier(a);await barrier(c);
  host=c.next(m=>m.t==="runHost");b.ws.close();assert.equal((await host).mid,1);
  error=a.next(m=>m.t==="error");a.send({t:"away",away:"yes"});assert.equal((await error).error,"bad_request");
});

const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const closed=ws=>new Promise(resolve=>ws.once("close",code=>resolve(code)));

test("protocol pongs keep a background tab connected while silent sockets still drop",async t=>{
  let clock=1_000_000;const logs=[];
  const app=createPartyServer({now:()=>clock,log:line=>logs.push(line)}),base=await app.listen();t.after(()=>app.close());
  const owner=await request(base,"/rooms",{profile:profile("甲")}),guest=await request(base,`/rooms/${owner.code}/join`,{profile:profile("乙")});
  // a stands for a throttled background tab: it sends nothing, but the browser
  // still answers protocol pings. b answers nothing at all.
  const a=await connect(base,{code:owner.code,mid:owner.mid,token:owner.token});
  const b=await connect(base,{code:guest.code,mid:guest.mid,token:guest.token},{autoPong:false});
  const bClosed=closed(b.ws);
  for(let step=0;step<3;step++){clock+=6000;await wait(1300);}
  await bClosed;
  assert.equal(a.ws.readyState,WebSocket.OPEN,"pong replies count as activity");
  assert.ok(logs.some(line=>line.startsWith(`party disconnect room=${owner.code} mid=2 code=1006`)),logs.join("\n"));
  assert.ok(!logs.some(line=>line.includes("mid=1 ")),"the answering tab was never dropped");
});

test("a rate-limited socket closes with a retryable code and reconnects to its slot",async t=>{
  const app=createPartyServer(),base=await app.listen();t.after(()=>app.close());
  const owner=await request(base,"/rooms",{profile:profile("甲")});
  const credentials={code:owner.code,mid:owner.mid,token:owner.token};
  const a=await connect(base,credentials),code=closed(a.ws);
  for(let index=0;index<300;index++)a.send({t:"ping",at:index});
  assert.equal(await code,PARTY_CLOSE.rate);
  const again=await connect(base,credentials);
  assert.equal(again.messages[0].me,owner.mid);
});

test("the leader keeps the role through the reconnect window and hands it on after",async t=>{
  let clock=1_000_000;
  const app=createPartyServer({now:()=>clock}),base=await app.listen();t.after(()=>app.close());
  const owner=await request(base,"/rooms",{profile:profile("甲")}),guest=await request(base,`/rooms/${owner.code}/join`,{profile:profile("乙")});
  const credentials={code:owner.code,mid:owner.mid,token:owner.token};
  let a=await connect(base,credentials);
  const b=await connect(base,{code:guest.code,mid:guest.mid,token:guest.token});
  let offline=b.next(m=>m.t==="room"&&m.room.members.some(x=>x.mid===1&&!x.online));a.ws.close();
  assert.equal((await offline).room.leader,1,"a dropped leader stays leader while it can still reconnect");
  a=await connect(base,credentials);
  assert.equal(a.messages[0].room.leader,1);
  offline=b.next(m=>m.t==="room"&&m.room.members.some(x=>x.mid===1&&!x.online));a.ws.close();await offline;
  const removed=b.next(m=>m.t==="room"&&m.room.members.length===1);clock+=31000;
  assert.equal((await removed).room.leader,2,"after the window the role moves to a member who is still here");
});

test("a running battle holds a dropped member's slot long enough to reload and come back",async t=>{
  let clock=1_000_000;
  const app=createPartyServer({now:()=>clock}),base=await app.listen();t.after(()=>app.close());
  const owner=await request(base,"/rooms",{profile:profile("甲")}),guest=await request(base,`/rooms/${owner.code}/join`,{profile:profile("乙")});
  const credentials={code:guest.code,mid:guest.mid,token:guest.token};
  const a=await connect(base,{code:owner.code,mid:owner.mid,token:owner.token});let b=await connect(base,credentials);
  for(const [peer,mid] of [[a,1],[b,2]]){const ready=peer.next(m=>m.t==="room"&&m.room.members.find(x=>x.mid===mid).ready);peer.send({t:"ready",ready:true});await ready;}
  const started=b.next(m=>m.t==="start");a.send({t:"start"});await started;
  for(const peer of [a,b]){const joined=peer.next(m=>m.t==="runWelcome");peer.send({t:"runReady"});await joined;}
  const offline=a.next(m=>m.t==="room"&&m.room.members.some(x=>x.mid===2&&!x.online));b.ws.close();await offline;
  // The fake clock moves in steps the connected leader answers, so only the
  // dropped member's silence counts.
  const advance=async ms=>{for(let left=ms;left>0;left-=10_000){clock+=Math.min(10_000,left);const pong=a.next(m=>m.t==="pong");a.send({t:"ping",at:clock});await pong;}await new Promise(resolve=>setTimeout(resolve,1100));};
  // Well past the 30 s lobby window, still inside the battle window.
  await advance(90_000);
  b=await connect(base,credentials);
  const welcome=b.messages.find(m=>m.t==="welcome");
  assert.equal(welcome.me,2);assert.equal(welcome.room.phase,"running");assert.equal(welcome.room.members.length,2);
  const joined=a.next(m=>m.t==="runJoin"&&m.m.mid===2);const back=b.next(m=>m.t==="runWelcome");b.send({t:"runReady"});
  assert.equal((await back).me,2);await joined;
  // A member who never comes back is still removed when the battle window ends.
  const left=a.next(m=>m.t==="room"&&m.room.members.some(x=>x.mid===2&&!x.online));b.ws.close();await left;
  await advance(170_000);assert.equal(app.rooms.get(owner.code).members.size,2);
  const gone=a.next(m=>m.t==="room"&&m.room.members.length===1);await advance(11_000);
  assert.deepEqual((await gone).room.members.map(m=>m.mid),[1]);
});

test("one trusted Caddy hop supplies a canonical client IP, otherwise use the peer", () => {
  const request = (ip, forwarded) => ({ socket: { remoteAddress: ip }, headers: { "x-forwarded-for": forwarded } });
  const gateway = dockerGateway("Iface Destination Gateway Flags\neth0 000012AC 00000000 0001\neth0 00000000 010012AC 0003");
  assert.equal(gateway, "172.18.0.1");
  assert.equal(dockerGateway("eth0 00000000 00000000"), null);
  const fromCaddy = partyClientAddress([gateway, "::1"]);
  assert.throws(() => partyClientAddress(["*"]), /PARTY_TRUSTED_PROXIES/);
  assert.equal(partyClientAddress()(request(gateway, "192.0.2.1")), gateway);
  assert.equal(fromCaddy(request("172.18.0.3", "192.0.2.1")), "172.18.0.3");
  assert.equal(fromCaddy(request("::ffff:172.18.0.1", "192.0.2.1, ::ffff:192.0.2.2 ")), "192.0.2.2");
  assert.equal(fromCaddy(request("::1", "2001:0db8:0:0:0:0:0:1")), "2001:db8::1");
  for (const invalid of [undefined, "", "192.0.2.1, invalid", "192.0.2.1,", "127.0.0.1:80", "fe80::1%eth0"])
    assert.equal(fromCaddy(request(gateway, invalid)), gateway);
});

test("Caddy clients have separate room request and world boss stream limits", async t => {
  const app = createPartyServer({ trustedProxies: ["127.0.0.1"], worldBoss: createWorldBoss() });
  const base = await app.listen();
  t.after(() => app.close());
  const headers = i => ({ "x-forwarded-for": "192.0.2." + i });
  const post = async i => {
    const response = await fetch(base + "/rooms", { method: "POST", headers: headers(i), body: "{}" });
    await response.text();
    return response.status;
  };
  for (let i = 0; i < 60; i++) assert.equal(await post(1), 400);
  assert.equal(await post(1), 429);
  assert.equal(await post(2), 400);
  const streams = [];
  try {
    for (let i = 0; i < 14; i++) {
      const response = await fetch(base + "/world-boss/stream", { headers: headers(i === 13 ? 2 : 1) });
      streams.push(response);
      assert.equal(response.status, i === 12 ? 503 : 200);
    }
  } finally {
    await Promise.all(streams.map(response => response.body.cancel()));
  }
});

test("an offline member can be removed at once, but not while they still fight on the shared map",async t=>{
  const boss=createWorldBoss({mode:"world",times:"always",minutes:60}),arena=createWorldBossArena({worldBoss:boss});
  const app=createPartyServer({sharedBoss:boss,sharedBossArena:arena}),base=await app.listen();t.after(()=>app.close());
  const owner=await request(base,"/rooms",{profile:profile("甲"),trip:{stage:"shared_boss",diff:{world:1}}}),people=[owner];
  for(const name of ["乙","丙"])people.push(await request(base,`/rooms/${owner.code}/join`,{profile:profile(name)}));
  const peers=[];for(const {code,mid,token} of people)peers.push(await connect(base,{code,mid,token}));
  const [a,b,c]=peers,refused=async(peer,packet)=>{const error=peer.next(m=>m.t==="error");peer.send(packet);return (await error).error;};
  const settled=(peer,test)=>{const last=peer.messages.findLast(m=>m.room)?.room;return last&&test(last)?last:peer.next(m=>m.t==="room"&&test(m.room)).then(m=>m.room);};
  const online=(room,mid)=>room.members.find(m=>m.mid===mid)?.online;
  assert.equal(await refused(b,{t:"kick",mid:3}),"leader_only");
  assert.equal(await refused(a,{t:"kick",mid:3}),"member_online");
  assert.equal(await refused(a,{t:"kick",mid:1}),"member_online");
  assert.equal(await refused(a,{t:"kick",mid:9}),"member_gone");
  const hunts=peers.map(peer=>peer.next(m=>m.t==="hunt"));
  for(const peer of peers)peer.send({t:"ready",ready:true});
  await settled(a,room=>room.members.every(m=>m.ready));a.send({t:"start"});
  const tickets=(await Promise.all(hunts)).map(m=>m.hunt.ticket);
  const player=arena.join({key:"anon:c",token:tickets[2],profile:profile("丙"),send(){},close(){}}).player;
  // Only the party connection dropped: they are still on the map.
  c.ws.terminate();await settled(a,room=>online(room,3)===false);
  assert.equal(await refused(a,{t:"kick",mid:3}),"member_online");
  // The browser is gone. Without the button the party waits three minutes for the slot.
  arena.leave(player);
  a.send({t:"lobby"});b.send({t:"lobby"});await settled(a,room=>room.members.filter(m=>m.hunting).length===1);
  assert.equal(await refused(a,{t:"start"}),"hunting");
  assert.equal(await refused(a,{t:"rejoin"}),"nobody_hunting");
  a.send({t:"kick",mid:3});
  assert.deepEqual((await settled(b,room=>room.members.length===2)).members.map(m=>[m.mid,!!m.hunting]),[[1,false],[2,false]]);
  assert.equal(arena.renew("nobody",tickets[2]).error,"closed");
  // The two left can go again.
  const again=b.next(m=>m.t==="hunt");
  a.send({t:"ready",ready:true});b.send({t:"ready",ready:true});
  await settled(a,room=>room.members.every(m=>m.ready));a.send({t:"start"});await again;
  b.send({t:"lobby"});
  // The leader closes the game: whoever is left takes over the party.
  a.ws.terminate();await settled(b,room=>online(room,1)===false);
  b.send({t:"kick",mid:1});
  const room=await settled(b,room=>room.members.length===1);
  assert.deepEqual([room.leader,room.members[0].mid],[2,2]);
});

test("a connection that never sends a request cannot keep the service from closing and saving",{timeout:5000},async()=>{
  let saved=0;
  const boss={tick(){},save(){saved++;}};
  const service=createPartyServer({worldBoss:boss,closeGraceMs:50});
  const socket=connectSocket(Number(new URL(await service.listen()).port),"127.0.0.1");
  socket.on("error",()=>{});
  await new Promise(resolve=>socket.once("connect",resolve));
  await new Promise(resolve=>setTimeout(resolve,50));
  await service.close();
  assert.equal(saved,1);
  socket.destroy();
});
