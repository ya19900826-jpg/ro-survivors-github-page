import {test} from "node:test";
import assert from "node:assert/strict";
import {mkdtempSync,rmSync,readFileSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {setImmediate as turn} from "node:timers/promises";
import {once} from "node:events";
import {randomUUID} from "node:crypto";
import {WebSocket} from "ws";
import {createGuildWar} from "../server/guild-war.mjs";
import {createPartyServer} from "../server/party-server.mjs";
import {watchWarCards} from "../server/guild-war-cards.mjs";
import {WAR_CARDS,WAR_PROTOCOL,HOUR,freshBuild,warStats} from "../ro-survivors-frontend-2026-12-02/standalone-guild-war-rules.js";

const release=JSON.parse(readFileSync(new URL("../ro-survivors-frontend-2026-12-02/standalone-guild-war-cards.json",import.meta.url)));
const hero={name:"守衛",look:{job:"swordsman",gender:"m"}};
const user=seat=>({seat,guild:"castle",name:"守城旅團",emblem:1});
const kit=(cards=[],accessory2Cards=[])=>({...freshBuild("swordsman"),cards,accessory2Cards});
const added=88881;
function update(){
  const data=structuredClone(release);
  data.cards[added]={slot:"accessory",stats:{maxHp:35}};
  return data;
}

test("the preparation endpoint advertises the cards the battle service actually accepts",async t=>{
  assert.deepEqual(release,{schema:1,protocol:WAR_PROTOCOL,cards:WAR_CARDS});
  const arena=createGuildWar({now:()=>1000});
  const server=createPartyServer({guildWar:{arena}});
  const url=await server.listen();
  t.after(()=>server.close());
  const status=async()=>await (await fetch(url+"/guild-war")).json();
  assert.deepEqual((await status()).cardIds,Object.keys(WAR_CARDS).map(Number));
  const build=kit([4133,4303,4253,4136,4169,4185],[4187]);
  const first=arena.join(user("first"),hero,build,0);
  assert.ok(first.id);
  const extra=kit([],[added]);
  const entries=[build,extra].map((build,i)=>({user:user("party"+i),profile:hero,build}));
  assert.deepEqual(arena.joinParty(entries,0),{error:"build",index:1});
  assert.equal(arena.roster().length,1);
  arena.updateCards(update());
  const state=await status();
  assert.ok(state.cardIds.includes(added));
  assert.equal(state.pendingCards,false);
  assert.equal(state.start,0);
  const party=arena.joinParty(entries,0);
  assert.equal(party.joined.length,2);
  assert.equal(arena.roster().find(p=>p.id===party.joined[1].id).mhp,warStats("swordsman",kit()).mhp+35);
  assert.equal(arena.join(user("bad"),hero,kit([added],[added]),0).error,"build");
  assert.equal(arena.join(user("bad"),hero,kit([],[4253]),0).error,"build");
  arena.leave(first.id);
  assert.equal(arena.join(user("first"),hero,build,0,true).id,first.id);
  assert.equal(Object.hasOwn(WAR_CARDS,added),false);
});

test("new cards survive recovery offline, stat changes wait for the next siege",t=>{
  const dir=mkdtempSync(join(tmpdir(),"war-cards-"));
  let at=1000;
  const options={now:()=>at,file:join(dir,"war.json")};
  let arena=createGuildWar(options);
  t.after(()=>{arena.close();rmSync(dir,{recursive:true,force:true});});
  const build=kit([4002]);
  const hp=warStats("swordsman",build).mhp;
  const member=user("early");
  const first=arena.join(member,hero,build,0);
  const next=update();
  next.cards[4002].stats.maxHp+=20;
  arena.updateCards(next);
  assert.ok(arena.pendingCards);
  const combined=kit([4002],[added]);
  const later=arena.join(user("late"),hero,combined,0);
  const health=id=>arena.roster().find(p=>p.id===id).mhp;
  assert.equal(health(first.id),hp);
  assert.equal(health(later.id),hp+35);
  arena.close();
  arena=createGuildWar(options);
  assert.ok(arena.pendingCards);
  assert.equal(arena.join(user("late"),hero,combined,0,true).id,later.id);
  assert.equal(health(later.id),hp+35);
  at=HOUR+10000;
  assert.equal(arena.status().start,HOUR);
  assert.equal(arena.pendingCards,false);
  assert.equal(health(arena.join(member,hero,combined,HOUR).id),hp+55);
});

test("the running service accepts a newly published card without disconnecting an existing fighter",async t=>{
  const arena=createGuildWar({now:()=>1000});
  const cardsUrl="https://game.example/war-cards.json";
  const feed=Promise.withResolvers(),request=globalThis.fetch;
  t.mock.method(globalThis,"fetch",(url,opts)=>String(url)===cardsUrl?feed.promise:request(url,opts));
  const server=createPartyServer({guildWar:{arena,cardsUrl,redeem:token=>user(token)}});
  const url=await server.listen();
  t.after(()=>server.close());
  async function enter(build){
    const ws=new WebSocket(url.replace("http:","ws:")+"/guild-war/socket",{origin:"http://localhost:8214"});
    await once(ws,"open");
    ws.send(JSON.stringify({t:"join",v:WAR_PROTOCOL,token:randomUUID(),start:0,profile:hero,build}));
    const packet=JSON.parse((await once(ws,"message"))[0]);
    assert.equal(packet.t,"welcome");
    return ws;
  }
  const fighter=await enter(kit([4253]));
  assert.ok(!arena.cardIds.includes(added));
  feed.resolve(Response.json(update()));
  await turn();
  const status=await (await fetch(url+"/guild-war")).json();
  assert.ok(status.cardIds.includes(added));
  const newcomer=await enter(kit([],[added]));
  assert.equal(fighter.readyState,WebSocket.OPEN);
  assert.equal(newcomer.readyState,WebSocket.OPEN);
  assert.equal(arena.roster().length,2);
});

test("malformed, incomplete or incompatible releases never partially replace the last good card table",t=>{
  const arena=createGuildWar({now:()=>1000});
  t.after(()=>arena.close());
  arena.updateCards(update());
  const valid=arena.cardIds;
  for(const edit of [
    d=>d.schema++,d=>d.protocol++,d=>delete d.cards[4253],d=>delete d.cards[added],
    d=>d.cards[added].slot="weapon",d=>d.cards[added].stats.maxHp=Infinity,
    d=>d.cards[added].stats.futureEffect=1,d=>d.cards[added].stats.constructor=1,
    d=>d.cards[added].stats.maxHp=-500,d=>d.cards[added].mvp="yes",
  ]){
    const data=update();
    data.cards[added+1]={slot:"armor",stats:{str:3}};
    edit(data);
    assert.throws(()=>arena.updateCards(data));
    assert.deepEqual(arena.cardIds,valid);
  }
  assert.ok(arena.join(user("a"),hero,kit([added]),0).id);
  assert.equal(arena.join(user("b"),hero,kit([added+1]),0).error,"build");
});

test("HTTPS card polling retries failed releases, validates before caching and stops on shutdown",async t=>{
  t.mock.timers.enable({apis:["setTimeout"]});
  const arena=createGuildWar({now:()=>1000});
  t.after(()=>arena.close());
  const requests=[],logs=[];
  const responses=[new Response("oops",{status:503}),Response.json({},{headers:{etag:'"broken"'}}),
    Response.json(update(),{headers:{etag:'"valid"'}}),new Response(null,{status:304})];
  t.mock.method(globalThis,"fetch",async(url,opts)=>{
    requests.push([url.href,opts.redirect,opts.headers["If-None-Match"]]);
    return responses.shift();
  });
  const source="https://game.example/war-cards.json";
  assert.throws(()=>watchWarCards("http://game.example/invalid",arena.updateCards));
  const stop=watchWarCards(source,arena.updateCards,{log:s=>logs.push(s)});
  t.after(stop);
  for(let i=0;i<4;i++){
    if(i)t.mock.timers.tick(60000);
    await turn();
    assert.equal(arena.cardIds.includes(added),i>=2);
    assert.deepEqual(requests[i],[source,"error",i===3?'"valid"':undefined]);
  }
  assert.equal(logs.length,1);
  stop();
  t.mock.timers.tick(60000);
  assert.equal(requests.length,4);
});
