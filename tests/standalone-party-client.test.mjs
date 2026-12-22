import test from "node:test";
import assert from "node:assert/strict";
import {WebSocket} from "ws";
import {createPartyServer} from "../server/party-server.mjs";
import {openParty,partyServerURL,partyHeartbeat,savedParty,waitingPartyBattle,subscribeBattleCount} from "../ro-survivors-frontend-2026-12-02/standalone-party-client.js";
import {createSharedPartyLoot} from "../ro-survivors-frontend-2026-12-02/standalone-party-combat.js";
import {PARTY_VERSION,validatePartyTrip} from "../ro-survivors-frontend-2026-12-02/standalone-party-protocol.js";
import {createWorldBoss} from "../server/world-boss.mjs";
import {createWorldBossArena} from "../server/world-boss-arena.mjs";

const profile=name=>({name:"玩家"+name,look:{job:"swordsman",gender:"m",equip:{}}});
test("character PvP never creates a room on a server without character rules",async()=>{
  const calls=[];
  await assert.rejects(openParty({serverUrl:"https://party.example/",profile:profile("甲"),mode:"pvp",pvpRules:"character",storage:null,
    fetchImpl:async(address,options)=>{calls.push({path:new URL(address).pathname,method:options.method??"GET"});return {ok:true,json:async()=>({modes:["pvp"],pvpTeamSizes:[1,2]})};}}),/pvp_unsupported/);
  assert.deepEqual(calls,[{path:"/health",method:"GET"}]);
});
async function until(predicate){const end=Date.now()+5000;while(!predicate()){if(Date.now()>end)throw Error("party client did not converge");await new Promise(r=>setTimeout(r,10));}}

test("town counts distinguish zero from a stale, missing or disconnected battle service", t=>{
  t.mock.timers.enable({apis:["setTimeout"]});
  let source;
  class News extends EventTarget {
    constructor(url){ super(); source=this; this.url=url; }
    close(){ this.closed=true; }
  }
  const counts=[],notices=[];
  const stop=subscribeBattleCount("https://example.org/v2",n=>counts.push(n),News,n=>notices.push(n));
  assert.equal(source.url,"https://example.org/v2/town/stream");
  const update=data=>source.dispatchEvent(new MessageEvent("battle-count",{data}));
  assert.deepEqual(counts,[]);
  update("18");
  const notice=data=>source.dispatchEvent(new MessageEvent("guild-war",{data}));
  notice("not json");
  notice('{"kind":"capture"}');
  assert.deepEqual(notices,[{kind:"capture"}]);
  assert.deepEqual(counts,[18]);
  source.dispatchEvent(new Event("error"));
  update("0");
  update("-1");
  update("3");
  t.mock.timers.tick(60000);
  assert.deepEqual(counts,[18,null,0,null,3,null]);
  update("2");
  stop();
  assert.ok(source.closed);
  notice('{"kind":"result"}');
  assert.equal(notices.length,1);
  update("1");
  t.mock.timers.tick(60000);
  assert.equal(counts.at(-1),2);
});

test("browser transport connects three guests, relays combat, and rejoins its original slot after a drop",async t=>{
  const app=createPartyServer(),url=await app.listen();t.after(()=>app.close());
  const sockets=[],clients=[],events=[[],[],[]];
  class LocalSocket extends WebSocket {constructor(url){super(url,{origin:"http://127.0.0.1"});sockets.push(this);}}
  const make=async(index,code)=>{
    const client=await openParty({serverUrl:url,profile:profile(["甲","乙","丙"][index]),code,WebSocketImpl:LocalSocket,
      onStart:room=>events[index].push({kind:"start",room}),onError:reason=>events[index].push({kind:"error",reason})});
    clients.push(client);t.after(()=>client.close());await until(()=>client.online);return client;
  };
  const a=await make(0,null),b=await make(1,a.room.code),c=await make(2,a.room.code);
  await until(()=>a.room.members.length===3&&a.room.members.every(m=>m.online));
  for(const peer of clients)peer.ready(true);
  await until(()=>a.room.members.every(m=>m.ready));a.start();
  await until(()=>events.every(list=>list.some(e=>e.kind==="start")));
  const links=clients.map((peer,index)=>peer.createRunLink({
    welcome:(me,host,mates)=>events[index].push({kind:"welcome",me,host,mates}),host:mid=>events[index].push({kind:"host",mid}),
    join(){},leave(){},data:(from,data)=>events[index].push({kind:"data",from,data}),status(){},chat(){},fatal:reason=>events[index].push({kind:"fatal",reason}),
  }));
  await until(()=>links.every(link=>link.online));
  links[1].send({k:"me",x:100,y:200,f:0,hp:100,mhp:100});
  await until(()=>events[0].some(e=>e.kind==="data"&&e.from===2));
  sockets[0].terminate();
  await until(()=>events[1].some(e=>e.kind==="host"&&e.mid===2));
  await until(()=>events[0].filter(e=>e.kind==="welcome").length===2&&links[0].online);
  const rejoined=events[0].filter(e=>e.kind==="welcome").at(-1);
  assert.equal(rejoined.me,1);assert.equal(rejoined.host,2);
  assert.deepEqual(events.flat().filter(e=>["fatal","error"].includes(e.kind)),[]);
});

test("a disconnected host settles once after the room replays the last card",async t=>{
  const app=createPartyServer(),url=await app.listen();t.after(()=>app.close());
  let interrupted=false;
  class LocalSocket extends WebSocket {
    constructor(address){super(address,{origin:"http://127.0.0.1"});}
  }
  class InterruptedSocket extends LocalSocket {
    addEventListener(type,listener,options){
      if(type!=="message")return super.addEventListener(type,listener,options);
      return super.addEventListener(type,event=>{
        const packet=JSON.parse(event.data);
        if(!interrupted&&packet.t==="loot"&&packet.d.ref===4204){
          interrupted=true;this.terminate();return;
        }
        listener(event);
      },options);
    }
  }
  const host=await openParty({serverUrl:url,profile:profile("甲"),WebSocketImpl:InterruptedSocket});
  t.after(()=>host.close());await until(()=>host.online);
  const mate=await openParty({serverUrl:url,profile:profile("乙"),code:host.room.code,WebSocketImpl:LocalSocket});
  t.after(()=>mate.close());await until(()=>mate.online);
  host.ready(true);mate.ready(true);
  await until(()=>host.room.members.length===2&&host.room.members.every(m=>m.ready));
  host.start();await until(()=>host.room.phase==="running"&&mate.room.phase==="running");
  const inventory=[],writes=[],guests=[];
  const loot=createSharedPartyLoot({netGot:(_kind,_value,ref)=>inventory.push(ref)});
  t.after(()=>loot.close());
  const handlers={welcome(){},host(){},join(){},leave(){},data(){},status(){},fatal:assert.fail};
  const owner=host.createRunLink({...handlers,status:s=>loot.connection(s),loot:d=>loot.receive(d)});
  const guest=mate.createRunLink({...handlers,loot:d=>guests.push(d.ref)});
  await until(()=>owner.online&&guest.online);
  for(const ref of [4166,4204])assert.equal(loot.send(owner,{id:crypto.randomUUID(),kind:"card",ref,value:0,quality:4}),true);
  owner.send({k:"over",win:true});
  assert.equal(loot.deferSettlement(()=>writes.push([...inventory])),true);
  await until(()=>interrupted&&writes.length&&guests.length===2);
  assert.deepEqual(writes,[[4166,4204]]);
  assert.deepEqual(guests,[4166,4204]);
  assert.equal(host.room.phase,"finished");
});

test("browser configuration permits secure endpoints and loopback development only",()=>{
  assert.equal(partyServerURL("https://battle.example.com").href,"https://battle.example.com/");
  assert.equal(partyServerURL("http://127.0.0.1:8787").protocol,"http:");
  for(const url of ["http://battle.example.com","javascript:alert(1)","https://user:password@battle.example.com","https://battle.example.com/?token=secret"])
    assert.throws(()=>partyServerURL(url));
});

async function pvpFixture(t,SocketImpl){
  const app=createPartyServer(),url=await app.listen();t.after(()=>app.close());
  class LocalSocket extends WebSocket {constructor(address){super(address,{origin:"http://127.0.0.1"});}}
  const clients=[];
  for(const [i,name] of ["配點甲","配點乙","配點丙","配點丁"].entries()){
    const client=await openParty({serverUrl:url,profile:profile(name),mode:"pvp",code:clients[0]?.room.code??null,WebSocketImpl:i===0?SocketImpl:LocalSocket});
    clients.push(client);t.after(()=>client.close());await until(()=>client.online);
  }
  const [owner]=clients;
  for(const client of clients)client.ready(true);
  await until(()=>owner.room.members.length===4&&owner.room.members.every(m=>m.ready));owner.start();
  await until(()=>owner.room.phase==="running");
  return {owner,room:app.rooms.get(owner.room.code)};
}

test("a preparation receipt lost during reconnect resolves the original request and retains the player slot",async t=>{
  const packets=[];let drop=true;
  class InterruptedSocket extends WebSocket {
    constructor(address){super(address,{origin:"http://127.0.0.1"});}
    send(raw){const packet=JSON.parse(raw);if(packet.t==="pvpPrepare")packets.push(packet);return super.send(raw);}
    addEventListener(type,listener,options){
      if(type!=="message")return super.addEventListener(type,listener,options);
      return super.addEventListener(type,event=>{
        if(drop&&JSON.parse(event.data).t==="pvpPrepareAck"){drop=false;this.terminate();return;}
        listener(event);
      },options);
    }
  }
  const {owner,room}=await pvpFixture(t,InterruptedSocket);
  assert.equal(await owner.preparePvp(true),true);
  assert.equal(packets.length,2);assert.equal(packets[0].id,packets[1].id,"reconnect must replay the pending receipt ID");
  assert.equal(owner.me,1);assert.equal(room.members.size,4);assert.deepEqual(room.pvp.view().preparing,[1]);
  assert.equal(await owner.preparePvp(false),true);assert.deepEqual(room.pvp.view().preparing,[]);
});

test("a preparation confirmation timeout releases an accepted server gate without opening an editor",async t=>{
  let dropped,drop=true;const lost=new Promise(resolve=>dropped=resolve);
  class MissingReceiptSocket extends WebSocket {
    constructor(address){super(address,{origin:"http://127.0.0.1"});}
    addEventListener(type,listener,options){
      if(type!=="message")return super.addEventListener(type,listener,options);
      return super.addEventListener(type,event=>{
        if(drop&&JSON.parse(event.data).t==="pvpPrepareAck"){drop=false;dropped();return;}
        listener(event);
      },options);
    }
  }
  const {owner,room}=await pvpFixture(t,MissingReceiptSocket);
  t.mock.timers.enable({apis:["setTimeout"]});
  const pending=owner.preparePvp(true);await lost;
  assert.deepEqual(room.pvp.view().preparing,[1]);
  const rejected=assert.rejects(pending,/無法確認開場狀態/);t.mock.timers.tick(10000);await rejected;
  t.mock.timers.reset();await until(()=>room.pvp.view().preparing.length===0);
  assert.equal(owner.online,true);assert.equal(room.phase,"running");
});

test("overlapping loading and editor preparation requests both recover their receipts after reconnect",async t=>{
  const packets=[];let drop=true;
  class InterruptedSocket extends WebSocket {
    constructor(address){super(address,{origin:"http://127.0.0.1"});}
    send(raw){const packet=JSON.parse(raw);if(packet.t==="pvpPrepare")packets.push(packet);return super.send(raw);}
    addEventListener(type,listener,options){
      if(type!=="message")return super.addEventListener(type,listener,options);
      return super.addEventListener(type,event=>{
        if(drop&&JSON.parse(event.data).t==="pvpPrepareAck"){drop=false;this.terminate();return;}
        listener(event);
      },options);
    }
  }
  const {owner,room}=await pvpFixture(t,InterruptedSocket);
  const loading=owner.preparePvp(true,null,false),editing=owner.preparePvp(true);
  assert.deepEqual(await Promise.all([loading,editing]),[true,true]);
  assert.deepEqual(packets.map(p=>p.id),[1,2,1,2]);
  assert.equal(room.members.get(1).editing,true);
  assert.deepEqual(room.pvp.view().preparing,[1]);
  assert.equal(await owner.preparePvp(false),true);
});

test("an editor confirmation timeout preserves a pre-existing asset-loading gate",async t=>{
  let dropped,drop=false;const lost=new Promise(resolve=>dropped=resolve);
  class MissingReceiptSocket extends WebSocket {
    constructor(address){super(address,{origin:"http://127.0.0.1"});}
    addEventListener(type,listener,options){
      if(type!=="message")return super.addEventListener(type,listener,options);
      return super.addEventListener(type,event=>{
        if(drop&&JSON.parse(event.data).t==="pvpPrepareAck"){drop=false;dropped();return;}
        listener(event);
      },options);
    }
  }
  const {owner,room}=await pvpFixture(t,MissingReceiptSocket);
  assert.equal(await owner.preparePvp(true,null,false),true);
  drop=true;t.mock.timers.enable({apis:["setTimeout"]});
  const pending=owner.preparePvp(true);await lost;assert.equal(room.members.get(1).editing,true);
  const rejected=assert.rejects(pending,/無法確認開場狀態/);t.mock.timers.tick(10000);await rejected;t.mock.timers.reset();
  await until(()=>room.members.get(1).editing===false);
  assert.deepEqual(room.pvp.view().preparing,[1]);
  assert.equal(await owner.preparePvp(false),true);assert.deepEqual(room.pvp.view().preparing,[]);
});

test("a finished battle keeps the party: everyone returns to the lobby and can go again",async t=>{
  const app=createPartyServer(),url=await app.listen();t.after(()=>app.close());
  class LocalSocket extends WebSocket {constructor(url){super(url,{origin:"http://127.0.0.1"});}}
  const starts=[[],[]],errors=[];
  const make=async(index,code)=>{
    const client=await openParty({serverUrl:url,profile:profile(["甲","乙"][index]),code,WebSocketImpl:LocalSocket,
      onStart:room=>starts[index].push(room.run),onError:reason=>errors.push(reason)});
    t.after(()=>client.close());await until(()=>client.online);return client;
  };
  const a=await make(0,null),b=await make(1,a.room.code),clients=[a,b];
  const run=async()=>{
    await until(()=>a.room.phase==="lobby"&&a.room.members.length===2&&a.room.members.every(m=>m.online));
    for(const peer of clients)peer.ready(true);
    await until(()=>a.room.members.every(m=>m.ready));
    const before=starts[0].length;a.start();await until(()=>starts.every(list=>list.length>before));
    const ended=[0,0];
    const links=clients.map((peer,index)=>peer.createRunLink({welcome(){},host(){},join(){},leave(){},status(){},chat(){},fatal(){},
      data:(from,data)=>{if(data.k==="over")ended[index]++;}}));
    await until(()=>links.every(link=>link.online));
    return {links,ended};
  };
  let {links,ended}=await run();
  links[0].send({k:"over",win:true});
  await until(()=>ended[1]===1&&a.room.phase==="finished");
  // Leader returns first, the room is ready for another run; the other still sees results.
  assert.equal(a.backToLobby(),true);links[0].close();
  await until(()=>b.room.phase==="lobby");
  assert.equal(a.closed,false);assert.equal(links[0].online,false,"the old battle link no longer speaks for the party");
  assert.equal(b.backToLobby(),true);links[1].close();
  assert.deepEqual(a.room.members.map(m=>m.ready),[false,false]);
  ({links}=await run());
  assert.equal(starts[0].length,2);assert.notEqual(starts[0][0],starts[0][1]);
  // Quitting mid-battle still leaves the party.
  assert.equal(b.backToLobby(),false);assert.equal(b.closed,true);
  await until(()=>a.room.members.length===1);
  assert.deepEqual(errors,[]);
});

test("browser transport reports a hidden tab so the room moves the battle host",async t=>{
  const app=createPartyServer(),url=await app.listen();t.after(()=>app.close());
  class LocalSocket extends WebSocket {constructor(url){super(url,{origin:"http://127.0.0.1"});}}
  class FakeDocument extends EventTarget {visibilityState="visible";}
  const docs=[new FakeDocument(),new FakeDocument()],events=[[],[]],clients=[];
  for(const [index,doc] of docs.entries()){
    const client=await openParty({serverUrl:url,profile:profile(["甲","乙"][index]),code:clients[0]?.room.code??null,WebSocketImpl:LocalSocket,documentImpl:doc,
      onStart:room=>events[index].push({kind:"start",room})});
    clients.push(client);t.after(()=>client.close());await until(()=>client.online);
  }
  await until(()=>clients[0].room.members.length===2&&clients[0].room.members.every(m=>m.online));
  for(const peer of clients)peer.ready(true);
  await until(()=>clients[0].room.members.every(m=>m.ready));clients[0].start();
  await until(()=>events.every(list=>list.some(e=>e.kind==="start")));
  const links=clients.map((peer,index)=>peer.createRunLink({
    welcome:(me,host)=>events[index].push({kind:"welcome",me,host}),host:(mid,why)=>events[index].push({kind:"host",mid,why}),
    join(){},leave(){},data(){},status(){},chat(){},fatal:reason=>events[index].push({kind:"fatal",reason}),
  }));
  await until(()=>links.every(link=>link.online));
  assert.equal(events[0].find(e=>e.kind==="welcome").host,1);
  docs[0].visibilityState="hidden";docs[0].dispatchEvent(new Event("visibilitychange"));
  await until(()=>events.every(list=>list.some(e=>e.kind==="host"&&e.mid===2&&e.why==="away")));
  docs[0].visibilityState="visible";docs[0].dispatchEvent(new Event("visibilitychange"));
  docs[1].visibilityState="hidden";docs[1].dispatchEvent(new Event("visibilitychange"));
  await until(()=>events[1].some(e=>e.kind==="host"&&e.mid===1&&e.why==="away"));
  assert.deepEqual(events.flat().filter(e=>e.kind==="fatal"),[]);
});

const memoryStorage=(entries=[])=>{const map=new Map(entries);return {getItem:key=>map.has(key)?map.get(key):null,setItem:(key,value)=>map.set(key,String(value)),removeItem:key=>map.delete(key),entries:()=>[...map]};};

test("a reloaded page reconnects to its saved slot and role instead of joining again",async t=>{
  const app=createPartyServer(),url=await app.listen();t.after(()=>app.close());
  const sockets=[];let blocked=false;
  // After the "reload" the old page is gone: its sockets can no longer reach the service.
  class LocalSocket extends WebSocket {constructor(target){super(blocked?"ws://127.0.0.1:9/":target,{origin:"http://127.0.0.1"});sockets.push(this);}}
  const storeA=memoryStorage(),errors=[];
  const a=await openParty({serverUrl:url,profile:profile("甲"),WebSocketImpl:LocalSocket,storage:storeA});t.after(()=>a.close());
  const b=await openParty({serverUrl:url,profile:profile("乙"),code:a.room.code,WebSocketImpl:LocalSocket,storage:memoryStorage()});t.after(()=>b.close());
  await until(()=>a.online&&b.online&&b.room.members.length===2);
  assert.equal(savedParty(url,profile("甲").name,storeA)?.mid,1);
  assert.equal(savedParty(url,profile("乙").name,storeA),null,"another character does not pick up this slot");
  const storeB=memoryStorage(storeA.entries());
  blocked=true;sockets[0].terminate();
  await until(()=>b.room.members.some(m=>m.mid===1&&!m.online));
  const again=await openParty({serverUrl:url,profile:profile("甲"),saved:savedParty(url,profile("甲").name,storeB),WebSocketImpl:class extends WebSocket{constructor(target){super(target,{origin:"http://127.0.0.1"});}},storage:storeB,
    onError:reason=>errors.push(reason)});
  await until(()=>again.online&&again.room?.members.every(m=>m.online));
  assert.equal(again.me,1);assert.equal(again.room.leader,1);assert.equal(again.room.members.length,2);
  assert.equal(waitingPartyBattle(url,profile("甲").name,storeB),null,"a lobby has no battle to go back to");
  again.close();
  assert.equal(savedParty(url,profile("甲").name,storeB),null,"leaving forgets the slot");
  // A slot the service no longer holds fails as expired and is forgotten.
  const stale={...savedParty(url,profile("甲").name,storeA),token:"x".repeat(32)};
  const storeC=memoryStorage([["ro-party-session",JSON.stringify(stale)]]);
  await openParty({serverUrl:url,profile:profile("甲"),saved:stale,WebSocketImpl:class extends WebSocket{constructor(target){super(target,{origin:"http://127.0.0.1"});}},storage:storeC,onError:reason=>errors.push(reason)});
  await until(()=>errors.length===1);
  assert.deepEqual(errors,["expired"]);assert.deepEqual(storeC.entries(),[]);
});

test("a page reloaded during a battle goes back into that battle",async t=>{
  const app=createPartyServer(),url=await app.listen();t.after(()=>app.close());
  let blocked=false;const sockets=[];
  class LocalSocket extends WebSocket {constructor(target){super(blocked?"ws://127.0.0.1:9/":target,{origin:"http://127.0.0.1"});sockets.push(this);}}
  const storeA=memoryStorage(),starts=[];
  const a=await openParty({serverUrl:url,profile:profile("甲"),WebSocketImpl:LocalSocket,storage:storeA,onStart:room=>starts.push(["a",room.run])});t.after(()=>a.close());
  const b=await openParty({serverUrl:url,profile:profile("乙"),code:a.room.code,WebSocketImpl:LocalSocket,storage:memoryStorage(),onStart:room=>starts.push(["b",room.run])});t.after(()=>b.close());
  await until(()=>a.online&&b.online&&a.room.members.length===2);
  a.ready(true);b.ready(true);await until(()=>a.room.members.every(m=>m.ready));a.start();
  await until(()=>starts.length===2);const run=a.room.run;
  const quiet={welcome(){},join(){},leave(){},host(){},data(){},status(){},chat(){},fatal(){}};
  const linkB=b.createRunLink(quiet);a.createRunLink(quiet);await until(()=>linkB.online);
  const storeB=memoryStorage(storeA.entries());
  blocked=true;sockets[0].terminate();
  await until(()=>b.room.members.some(m=>m.mid===1&&!m.online));
  const waiting=waitingPartyBattle(url,profile("甲").name,storeB);
  assert.equal(waiting?.code,a.room.code,"the plaza can offer the battle this tab dropped out of");
  assert.equal(waiting.hold,180000,"the service says how long a battle holds the slot");
  assert.equal(waitingPartyBattle(url,profile("乙").name,storeB),null,"only for the same character");
  assert.equal(waitingPartyBattle(url,profile("甲").name,storeB,waiting.at+176000),null,"not once the slot is about to go");
  const restarted=[];
  const again=await openParty({serverUrl:url,profile:profile("甲"),saved:savedParty(url,profile("甲").name,storeB),WebSocketImpl:class extends WebSocket{constructor(target){super(target,{origin:"http://127.0.0.1"});}},storage:storeB,
    onStart:room=>restarted.push(room)});t.after(()=>again.close());
  await until(()=>restarted.length===1);
  assert.equal(restarted[0].run,run,"the reloaded page starts the battle that is still running");
  const welcomes=[];const link=again.createRunLink({...quiet,welcome:(me,host,mates)=>welcomes.push({me,host,mates})});
  await until(()=>link.online&&welcomes.length===1);
  assert.equal(welcomes[0].me,1);assert.deepEqual(welcomes[0].mates.map(m=>m.mid),[2]);
  assert.equal(restarted.length,1,"rejoining the battle does not start it twice");
  // Leaving the party forgets it, so nothing is offered afterwards.
  again.close();assert.equal(waitingPartyBattle(url,profile("甲").name,storeB),null);
});

test("heartbeat drops the connection only after a ping goes unanswered",()=>{
  let beat=partyHeartbeat(10_000,9_000,0);
  assert.deepEqual(beat,{offline:false,pingSentAt:10_000});
  // A background tab's timer comes back a minute later: the last reply is old, but nothing is owed.
  beat=partyHeartbeat(70_000,10_050,beat.pingSentAt);
  assert.deepEqual(beat,{offline:false,pingSentAt:70_000});
  // That ping goes unanswered: keep pinging, measured from the first unanswered one.
  assert.deepEqual(partyHeartbeat(75_000,10_050,70_000),{offline:false,pingSentAt:70_000});
  assert.deepEqual(partyHeartbeat(82_001,10_050,70_000),{offline:true,pingSentAt:70_000});
});

test("retryable closes reconnect, and a hidden tab does not give up its slot",t=>{
  t.mock.timers.enable({apis:["setTimeout","setInterval","Date"],now:1_000_000});
  const sockets=[],errors=[];
  class FakeSocket extends EventTarget {
    readyState=0;sent=[];
    constructor(){super();sockets.push(this);}
    send(value){this.sent.push(JSON.parse(value));}
    close(){this.drop(1005);}
    drop(code){if(this.readyState===3)return;this.readyState=3;this.dispatchEvent(Object.assign(new Event("close"),{code}));}
    open(){this.readyState=1;this.dispatchEvent(new Event("open"));}
    message(value){this.dispatchEvent(Object.assign(new Event("message"),{data:JSON.stringify(value)}));}
  }
  class FakeDocument extends EventTarget {visibilityState="visible";}
  const doc=new FakeDocument(),show=state=>{doc.visibilityState=state;doc.dispatchEvent(new Event("visibilitychange"));};
  let client;
  openParty({serverUrl:"http://127.0.0.1:8787",profile:profile("甲"),saved:{code:"ABCDEF",mid:1,token:"t".repeat(32)},WebSocketImpl:FakeSocket,documentImpl:doc,storage:null,
    onError:reason=>errors.push(reason)}).then(value=>{client=value;});
  const room={v:PARTY_VERSION,code:"ABCDEF",phase:"lobby",leader:1,host:1,members:[]};
  sockets[0].open();assert.equal(sockets[0].sent[0].t,"hello");sockets[0].message({t:"welcome",me:1,room});
  // The service's rate-limit and slow-connection closes keep the slot.
  sockets[0].drop(4003);t.mock.timers.tick(500);
  assert.equal(sockets.length,2);
  sockets[1].drop(4002);t.mock.timers.tick(1000);
  assert.equal(sockets.length,3);
  // Hidden past the 25 s reconnect deadline: keep trying rather than give up.
  show("hidden");t.mock.timers.setTime(Date.now()+30_000);
  sockets[2].drop(1006);t.mock.timers.tick(5000);
  assert.equal(sockets.length,4);assert.deepEqual(errors,[]);
  // Back in the foreground: reconnect at once, with a fresh window.
  show("visible");
  assert.equal(sockets.length,5);
  sockets[4].drop(1006);t.mock.timers.tick(5000);
  assert.equal(sockets.length,6);assert.deepEqual(errors,[]);
  t.mock.timers.setTime(Date.now()+10_000);sockets[5].drop(1006);
  assert.deepEqual(errors,["expired"]);
  client?.close();
});

test("a party goes to the shared world boss with tickets for one map and keeps its room",async t=>{
  let at=Date.UTC(2026,11,22,4,40);
  const boss=createWorldBoss({mode:"world",now:()=>at}),arena=createWorldBossArena({worldBoss:boss,now:()=>at,cap:3,maxMaps:1});
  const app=createPartyServer({sharedBoss:boss,sharedBossArena:arena}),url=await app.listen();t.after(()=>app.close());
  const sockets=[[],[],[]],events=[[],[],[]],clients=[];
  const make=async(index,code)=>{
    class LocalSocket extends WebSocket {constructor(address){super(address,{origin:"http://127.0.0.1"});sockets[index].push(this);}}
    const client=await openParty({serverUrl:url,profile:profile(["甲","乙","丙"][index]),code,storage:null,WebSocketImpl:LocalSocket,
      onStart:()=>events[index].push("start"),onHunt:hunt=>events[index].push(hunt),onError:reason=>events[index].push(reason)});
    clients.push(client);t.after(()=>client.close());await until(()=>client.online);return client;
  };
  const host=await make(0,null),mate=await make(1,host.room.code);
  const trip=validatePartyTrip({stage:"shared_boss",diff:{world:1,hp:9,bank:1}});
  assert.deepEqual(trip,{stage:"shared_boss",diff:{count:1,damage:1,hp:1,speed:1,events:1,world:1,pace:2}});
  assert.equal(validatePartyTrip({stage:"shared_boss",diff:{}}),null);
  host.setTrip(trip);await until(()=>mate.room.trip.stage==="shared_boss");
  const ready=async list=>{for(const client of list)client.ready(true);await until(()=>host.room.members.filter(m=>m.ready).length===list.length);};
  // Closed: nobody leaves, and the party stays ready for the opening.
  at+=30*60000;assert.equal(boss.view().active,false);
  await ready([host,mate]);host.start();await until(()=>events[0].length);
  assert.deepEqual(events,[["shared_boss_closed"],[],[]]);
  at+=30*60000;boss.view();
  // Not enough room for everyone: nobody leaves either.
  const strangers=[1,2].map(i=>{const result=arena.join({key:"anon:"+i,profile:profile("路"+i),send(){},close(){}});return result.player;});
  host.start();await until(()=>events[0].length===2);
  assert.deepEqual([events[0][1],events[1]],["shared_boss_full",[]]);
  assert.ok(host.room.members.every(m=>m.ready));
  strangers.forEach(player=>arena.leave(player));
  host.start();await until(()=>events[1].length===1&&events[0].length===3);
  const hunts=[events[0][2],events[1][0]];
  assert.notEqual(hunts[0].ticket,hunts[1].ticket);
  assert.ok(!JSON.stringify(host.room).includes(hunts[1].ticket),"a teammate's ticket is private");
  assert.equal(host.room.phase,"lobby");
  assert.deepEqual(host.room.members.map(m=>[m.ready,m.hunting]),[[false,true],[false,true]]);
  // The tickets work and lead to one map.
  const seats=hunts.map((hunt,i)=>arena.join({key:"anon:party"+i,token:hunt.ticket,profile:profile("員"+i),send(){},close(){}}).player);
  assert.equal(seats[0].map,seats[1].map);assert.equal(seats[0].party,seats[1].party);
  // The leader falls first and waits at the gate. The party cannot leave without the other one.
  host.huntOver();await until(()=>!mate.room.members[0].hunting);
  assert.equal(mate.room.members[1].hunting,true);
  host.start();await until(()=>events[0].at(-1)==="hunting");
  mate.huntOver();await until(()=>host.room.members.every(m=>!m.hunting));
  seats.forEach(player=>arena.leave(player,true));
  // Again. This time the member's connection drops at the very moment of the start.
  await ready([host,mate]);
  sockets[1].at(-1).send=()=>{};
  sockets[1].at(-1).removeAllListeners("message");
  host.start();await until(()=>typeof events[0].at(-1)==="object");
  assert.equal(events[1].length,1);
  sockets[1].at(-1).terminate();
  await until(()=>events[1].length===2);
  assert.equal(arena.unused(events[1][1].ticket),true);
  // Once used, a reconnect no longer sends the member off again.
  arena.join({key:"anon:mate",token:events[1][1].ticket,profile:profile("乙"),send(){},close(){}});
  sockets[1].at(-1).terminate();await until(()=>mate.online&&sockets[1].length===3);
  assert.equal(events[1].length,2);
  assert.ok(!events.flat().includes("start"),"no captain-hosted battle was started");
});

test("a fallen member goes back to teammates, and the party chat works during the hunt",async t=>{
  let at=Date.UTC(2026,11,22,4,40);
  const boss=createWorldBoss({mode:"world",now:()=>at}),arena=createWorldBossArena({worldBoss:boss,now:()=>at,cap:4,maxMaps:1});
  const app=createPartyServer({sharedBoss:boss,sharedBossArena:arena}),url=await app.listen();t.after(()=>app.close());
  const hunts=[[],[],[]],errors=[[],[],[]],chats=[[],[],[]],clients=[];
  const make=async(index,code)=>{
    class LocalSocket extends WebSocket {constructor(address){super(address,{origin:"http://127.0.0.1"});}}
    const client=await openParty({serverUrl:url,profile:profile(["甲","乙","丙"][index]),code,storage:null,WebSocketImpl:LocalSocket,
      onHunt:hunt=>hunts[index].push(hunt),onError:reason=>errors[index].push(reason)});
    clients.push(client);t.after(()=>client.close());await until(()=>client.online);return client;
  };
  const play=(index,ticket)=>arena.join({key:"anon:"+index,token:ticket,profile:profile("員"+index),send(){},close(){}}).player;
  const a=await make(0,null),b=await make(1,a.room.code),c=await make(2,a.room.code);
  a.rejoinHunt();await until(()=>errors[0].length);assert.deepEqual(errors[0],["nobody_hunting"]);
  a.setTrip(validatePartyTrip({stage:"shared_boss",diff:{world:1}}));await until(()=>c.room.trip.stage==="shared_boss");
  for(const client of clients)client.ready(true);
  await until(()=>a.room.members.every(m=>m.ready));a.start();await until(()=>hunts.every(list=>list.length===1));
  const seats=hunts.map((list,i)=>play(i,list[0].ticket));
  // Chat works during the hunt, once the battle takes over the connection.
  clients.forEach((client,i)=>client.rebind({onChat:message=>chats[i].push(message.text),onHunt:hunt=>hunts[i].push(hunt),onError:reason=>errors[i].push(reason)}));
  b.say("補我");await until(()=>chats.every(list=>list.length));assert.deepEqual(chats,[["補我"],["補我"],["補我"]]);
  // B falls and goes back, without the others having to come home or ready up.
  b.rejoinHunt();await until(()=>errors[1].length);assert.deepEqual(errors[1],["hunting"]);
  arena.leave(seats[1],true);b.huntOver();await until(()=>!a.room.members[1].hunting);
  b.rejoinHunt();await until(()=>hunts[1].length===2);
  assert.notEqual(hunts[1][1].ticket,hunts[1][0].ticket);
  seats[1]=play(1,hunts[1][1].ticket);
  assert.equal(seats[1].map,seats[0].map);assert.equal(seats[1].party,seats[0].party);
  await until(()=>a.room.members[1].hunting);
});
