import test from "node:test";
import assert from "node:assert/strict";
import {createDuelMatch} from "../server/duel-match.mjs";
import {DUEL_PICKS,DUEL_SECONDS,duelDamage,validDuelCast} from "../ro-survivors-frontend-2026-12-02/standalone-duel-protocol.js";
import {validPvpChallenge,challengeIdentity} from "../ro-survivors-frontend-2026-12-02/standalone-town-pvp-protocol.js";
function fixture(random){
 let time=1000000;const packets=[],members=new Map([1,2].map((mid,team)=>[mid,{mid,team,running:true,preparing:false,online:true}])),room={members,phase:"running"};
 const match=createDuelMatch(room,{now:()=>time,send:(m,p)=>packets.push({to:m.mid,...p}),broadcast:(r,p)=>packets.push(p),live:m=>m?.online,random});
 const build=(mid,skills=20,chests=20,ready=true,cards={})=>match.handle(members.get(mid),{t:"duelBuild",skills,chests,ready,mhp:1000,stats:{def:0,mdef:0,armor:0,reduction:0,...cards}});
 const hit=(mid,seq,damage=100,control=0,slow=0)=>match.handle(members.get(mid),{t:"duelHit",seq,damage,control,slow});
 const start=()=>{build(1);build(2);time+=3000;match.tick();};
 return {room,match,members,packets,build,hit,start,advance:ms=>{time+=ms;match.tick();},player:mid=>match.view().players.find(p=>p.mid===mid)};
}
test("duel waits for exactly twenty skill and twenty chest choices from both players, then an explicit ready",()=>{
 const f=fixture();f.build(1,19,20);assert.equal(f.player(1).skills,0);f.build(1,21,20);assert.equal(f.player(1).skills,0);
 f.build(1,20,0,false);f.build(2,20,20,true);assert.equal(f.match.view().startAt,null);f.build(1,20,19,true);assert.equal(f.player(1).chests,0);
 f.build(1,20,20,false);assert.equal(f.match.view().startAt,null);f.build(1);assert.equal(f.match.view().startAt,1003000);
 f.hit(1,1,10000);assert.equal(f.player(2).hp,1000);f.advance(3000);f.hit(1,1,100);assert.equal(f.player(2).hp,980);
});
test("canonical duel damage is idempotent, cannot hit oneself, and ignores client HP reports",()=>{
 const f=fixture();f.start();f.hit(1,1,100);f.hit(1,1,100);f.hit(1,0,100);assert.equal(f.player(2).hp,980);assert.equal(f.player(1).hp,1000);
 f.match.handle(f.members.get(2),{t:"pvpState",players:[{mid:2,hp:1000,mhp:1000,down:false}]});assert.equal(f.player(2).hp,980);
 f.hit(1,2,NaN);f.hit(1,2,-1);assert.equal(f.player(2).hp,980);f.hit(1,2,100);assert.equal(f.player(2).hp,960);
});
test("burst damage, healing and control have independent duel limits",()=>{
 const f=fixture();f.start();for(let seq=1;seq<=10;seq++)f.hit(1,seq,1e9,.8,30);assert.equal(f.player(2).hp,500);
 const first=f.player(2);assert.equal(first.controlUntil,1003600);assert.equal(first.slowUntil,1005000);f.hit(2,1,100);assert.equal(f.player(1).hp,1000);
 f.advance(700);f.hit(1,11,0,30);assert.equal(f.player(2).controlUntil,first.controlUntil,"control immunity prevents indefinite refresh");
 f.match.handle(f.members.get(2),{t:"duelHeal",seq:1,amount:1e9});assert.equal(f.player(2).hp,750);f.match.handle(f.members.get(2),{t:"duelHeal",seq:2,amount:1e9});assert.equal(f.player(2).hp,750);
 assert.equal(duelDamage(100,{mhp:1000,armor:5,reduction:.5}),7.5);
});
test("the dragon cards resist, ward and break an opponent's magic only",()=>{
 const spell=(f,seq,magic=true,extra={})=>f.match.handle(f.members.get(1),{t:"duelHit",seq,damage:100,control:0,slow:0,...magic===null?{}:{magic},...extra});
 const duel=(cards,random=()=>.99)=>{const f=fixture(random);f.build(1);f.build(2,20,20,true,cards);f.advance(3000);return f;};
 const resist=duel({magicResist:.1});spell(resist,1);assert.equal(resist.player(2).hp,982);spell(resist,2,false);assert.equal(resist.player(2).hp,962);
 spell(resist,3,null);assert.equal(resist.player(2).hp,942,"a hit from an older client is not magic");spell(resist,4,"yes");assert.equal(resist.player(2).hp,942);
 let roll=.05;const ward=duel({magicWardChance:.05},()=>roll);spell(ward,1);assert.equal(ward.player(2).hp,980);
 roll=.049;spell(ward,2,false);assert.equal(ward.player(2).hp,960);spell(ward,3,true,{control:.5,slow:1});assert.equal(ward.player(2).hp,960);assert.equal(ward.player(2).controlUntil,0);assert.equal(ward.player(2).slowUntil,0);
 assert.equal(ward.packets.findLast(p=>p.t==="duelImpact").d.warded,true);
 roll=.99;ward.advance(1999);spell(ward,4);assert.equal(ward.player(2).hp,960);spell(ward,5,false);assert.equal(ward.player(2).hp,940);ward.advance(1);spell(ward,6);assert.equal(ward.player(2).hp,920);
 roll=.079;const breaker=duel({spellBreakChance:.08},()=>roll);spell(breaker,1);assert.equal(breaker.player(2).hp,1000);roll=.08;spell(breaker,2);assert.equal(breaker.player(2).hp,980);
 const forged=fixture();forged.build(2,20,20,true,{magicResist:2});assert.equal(forged.player(2).ready,false);
});
test("reconnection keeps HP, ready state and receipts; disconnect before countdown cancels that countdown",()=>{
 const f=fixture();f.build(1);f.build(2);f.members.get(2).online=false;f.advance(500);assert.equal(f.match.view().startAt,null);
 f.members.get(2).online=true;f.match.tick();assert.equal(f.match.view().startAt,1003500);f.advance(3000);f.hit(1,1,100);f.match.welcome(f.members.get(2));
 const restored=f.packets.at(-1).d;assert.equal(restored.players.find(p=>p.mid===2).hp,980);assert.equal(restored.players[0].seq,1);assert.ok(restored.players.every(p=>p.ready));f.hit(1,1,100);assert.equal(f.player(2).hp,980);
});

test("withdrawing readiness cancels the countdown, and leaving active combat forfeits",()=>{
 const f=fixture();f.build(1);f.build(2);assert.ok(f.match.view().startAt);f.build(1,20,20,false);assert.equal(f.match.view().startAt,null);
 f.build(1);f.advance(3000);f.members.delete(2);f.match.tick();assert.equal(f.match.view().result.winner,0);assert.equal(f.match.view().result.reason,"leave");
});
test("a defeat ends both clients' match once and later heals cannot revive the loser",()=>{
 const f=fixture();f.start();for(let round=0;round<3;round++){for(let i=1;i<=4;i++)f.hit(1,round*4+i,1e9);f.advance(1100);}
 assert.equal(f.room.phase,"finished");const result=f.match.view().result;assert.equal(result.winner,0);assert.equal(result.reason,"elimination");
 f.match.handle(f.members.get(2),{t:"duelHeal",seq:30,amount:1e9});assert.deepEqual(f.match.view().result,result);assert.equal(f.player(2).hp,0);
});
test("timeout uses HP percentage and temporary disconnects have a 25 second grace",()=>{
 const f=fixture();f.start();f.hit(1,1,100);f.advance(DUEL_SECONDS*1000);assert.equal(f.match.view().result.winner,0);assert.equal(f.match.view().result.reason,"time");
 const g=fixture();g.start();g.members.get(2).online=false;g.members.get(2).disconnectedAt=g.match.view().serverNow;g.advance(24000);assert.equal(g.match.view().result,null);g.advance(1001);assert.equal(g.match.view().result.reason,"disconnect");
 const h=fixture();h.start();h.advance(DUEL_SECONDS*1000);assert.equal(h.match.view().result.winner,null);
});
test("duel invitations preserve mode identity and cannot become two-versus-two",()=>{
 const c={type:"pvp-request",inviteId:crypto.randomUUID(),rules:"duel",size:1,teams:[[crypto.randomUUID()],[crypto.randomUUID()]],rooms:[null,null],mids:[[0],[0]],expiresAt:Date.now()+60000};
 assert.equal(validPvpChallenge(c).rules,"duel");assert.notEqual(challengeIdentity(c),challengeIdentity({...c,rules:"character"}));assert.equal(validPvpChallenge({...c,size:2}),null);assert.equal(DUEL_PICKS,20);
});

test("opponent skill visuals are validated and never become another damage claim",()=>{
 const f=fixture();f.start();const actor=f.members.get(1),cast=["coldbolt",2,{e:[1]}];
 f.match.handle(actor,{t:"duelCast",cast});assert.deepEqual(f.packets.at(-1),{to:2,t:"duelCast",d:cast});assert.equal(f.player(2).hp,1000);
 for(const row of [["coldbolt",Infinity,null],["<script>",1,null],["coldbolt",1,{x:NaN,y:1,r:1}],["coldbolt",1,{e:[-1]}],["coldbolt",1,[]]])assert.equal(validDuelCast(row),false);
});

test("unchanged preparation heartbeats do not hold an abandoned draft forever",()=>{
 const f=fixture();f.build(1,3,0,false);f.advance(800000);f.build(1,3,0,false);f.advance(100001);assert.match(f.match.view().cancelled,/準備逾時/);
});

test("live defensive buffs expire and immunity blocks both damage and control",()=>{
 const f=fixture();f.start();f.match.handle(f.members.get(2),{t:"duelFrame",x:0,y:0,f:0,ward:{immune:true,armor:0,reduction:0}});f.hit(1,1,100,.6,2);assert.equal(f.player(2).hp,1000);assert.equal(f.player(2).controlUntil,0);
 f.advance(501);f.hit(1,2,100);assert.equal(f.player(2).hp,980);
 f.match.handle(f.members.get(2),{t:"duelFrame",x:0,y:0,f:0,ward:{immune:false,armor:0,reduction:.5}});f.hit(1,3,100);assert.equal(f.player(2).hp,970);
 assert.ok(duelDamage(1,{mhp:1000,armor:1000,reduction:.5})>0,"ordinary armor retains native minimum chip damage");
});

test("evasion from opening chest builds participates in the shared damage journal",()=>{
 const f=fixture();f.start();f.match.handle(f.members.get(2),{t:"duelFrame",x:0,y:0,f:0,ward:{immune:false,armor:0,reduction:0,flee:.5}});
 f.hit(1,1,100);assert.equal(f.player(2).hp,980);f.hit(1,2,100,.6);assert.equal(f.player(2).hp,980);assert.equal(f.player(2).controlUntil,0);f.hit(1,3,100);assert.equal(f.player(2).hp,960);
});

test("shield receipts absorb before HP and repeated frames never refill an existing shield",()=>{
 const f=fixture();f.start();const ward={immune:false,armor:0,reduction:0,shield:{id:1,hp:30}};
 f.match.handle(f.members.get(2),{t:"duelFrame",x:0,y:0,f:0,ward});f.hit(1,1,100);assert.equal(f.player(2).hp,1000);assert.equal(f.player(2).shieldHp,10);
 f.match.handle(f.members.get(2),{t:"duelFrame",x:0,y:0,f:0,ward});f.hit(1,2,100);assert.equal(f.player(2).hp,990);assert.equal(f.player(2).shieldHp,0);assert.equal(f.packets.findLast(p=>p.t==="duelImpact").d.absorbed,10);
 f.match.handle(f.members.get(2),{t:"duelFrame",x:0,y:0,f:0,ward:{...ward,shield:{id:2,hp:30}}});assert.equal(f.player(2).shieldHp,30);
});

test("reflection is tied to one real incoming hit and cannot reflect another reflection",()=>{
 const f=fixture();f.start();f.hit(1,1,100);
 f.match.handle(f.members.get(2),{t:"duelHit",seq:1,damage:100,control:0,slow:0,reactionTo:1});assert.equal(f.player(1).hp,980);
 f.match.handle(f.members.get(2),{t:"duelHit",seq:2,damage:100,control:0,slow:0,reactionTo:1});assert.equal(f.player(1).hp,980);
 f.match.handle(f.members.get(1),{t:"duelHit",seq:2,damage:100,control:0,slow:0,reactionTo:1});assert.equal(f.player(2).hp,980);
 assert.equal(f.packets.findLast(p=>p.t==="duelImpact").d.reaction,true);
});

test("heal receipts report applied healing and cannot recreate overheal as HP",()=>{
 const f=fixture();f.start();f.match.handle(f.members.get(2),{t:"duelHeal",seq:1,amount:100});assert.equal(f.packets.findLast(p=>p.t==="duelHealAck").d.amount,0);
 f.hit(1,1,100);f.match.handle(f.members.get(2),{t:"duelHeal",seq:2,amount:10});assert.equal(f.player(2).hp,985);assert.equal(f.packets.findLast(p=>p.t==="duelHealAck").d.amount,5);
});

test("the room API gates duel capabilities, routes opposing movement and shares a canonical outcome",async t=>{
 const {createPartyServer}=await import("../server/party-server.mjs"),{openParty}=await import("../ro-survivors-frontend-2026-12-02/standalone-party-client.js"),{WebSocket}=await import("ws"),{PVP_CAPABILITY}=await import("../ro-survivors-frontend-2026-12-02/standalone-pvp-protocol.js");
 let at=Date.now();const app=createPartyServer({now:()=>at,rateNow:Date.now}),base=await app.listen(),clients=[];t.after(async()=>{for(const c of clients)c.close();await app.close();});
 class Socket extends WebSocket{constructor(url){super(url,{origin:"http://127.0.0.1"});}}
 const profile=name=>({name,look:{job:"swordsman",gender:"m",equip:{}}}),wait=async fn=>{const end=Date.now()+5000;while(!fn()){if(Date.now()>end)throw Error("duel API did not converge");await new Promise(r=>setTimeout(r,10));}};
 const old=await fetch(base+"/rooms",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({v:2,mode:"pvp",pvpRules:"duel",teamSize:1,profile:profile("舊版"),capabilities:[PVP_CAPABILITY,"pvp-preparation-v1","pvp-1v1-v1"]})});assert.equal(old.status,426);assert.equal(app.rooms.size,0);
 const a=await openParty({serverUrl:base,profile:profile("決鬥甲"),mode:"pvp",teamSize:1,pvpRules:"duel",storage:null,WebSocketImpl:Socket});clients.push(a);await wait(()=>a.online);
 const b=await openParty({serverUrl:base,profile:profile("決鬥乙"),code:a.room.code,storage:null,WebSocketImpl:Socket});clients.push(b);await wait(()=>b.online);
 const room=app.rooms.get(a.room.code),messages=[[],[]];for(const [i,c]of clients.entries())c.onPvp(message=>messages[i].push(message));
 a.ready(true);b.ready(true);await wait(()=>[...room.members.values()].every(m=>m.ready));a.start();await wait(()=>room.phase==="running");
 const links=clients.map(c=>c.createRunLink({welcome(){},status(){},data(){},chat(){}}));await wait(()=>links.every(link=>link.online));
 for(const c of clients)c.sendPvp({t:"duelBuild",skills:20,chests:20,ready:true,mhp:1000,stats:{def:0,mdef:0,armor:0,reduction:0}});await wait(()=>room.pvp.view().startAt!==null);at+=3000;room.pvp.tick();
 a.sendPvp({t:"duelFrame",x:100,y:100,f:2});await wait(()=>messages[1].some(m=>m.t==="duelFrame"));assert.equal(messages[1].find(m=>m.t==="duelFrame").d.mid,a.me);
 a.sendPvp({t:"duelHit",seq:1,damage:100,control:0,slow:0});await wait(()=>messages.every(list=>list.some(m=>m.t==="duelImpact")));assert.equal(room.pvp.view().players.find(p=>p.mid===b.me).hp,980);
 at+=DUEL_SECONDS*1000;room.pvp.tick();await wait(()=>messages.every(list=>list.some(m=>m.t==="pvp"&&m.d.result)));assert.equal(room.pvp.view().result.winner,0);
});
