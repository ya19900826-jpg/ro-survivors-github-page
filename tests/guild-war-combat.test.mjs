import test from "node:test";
import assert from "node:assert/strict";
import {mkdtempSync,readFileSync,writeFileSync,rmSync} from "node:fs";
import {join,dirname} from "node:path";
import {tmpdir} from "node:os";
import {createGuildWar} from "../server/guild-war.mjs";
import {defaults} from "../server/guild-war-settings.mjs";
import {profiles} from "../server/guild-war-data.mjs";
import {WAR_PROTOCOL,freshBuild,CENTER,METAL_HP,WAR_MONSTERS,WAR_ACTIONS,WAR_WEAPONS} from "../ro-survivors-frontend-2026-12-02/standalone-guild-war-rules.js";
import {levelHand,addLevel,chestHand,addChest} from "../ro-survivors-frontend-2026-12-02/standalone-guild-war-rolls.js";

const soldier=()=>({...freshBuild("swordsman"),skills:["bash","magnum","endure","hp_recovery"]});
const user=(seat,guild=seat)=>({guild,seat,name:guild,emblem:1});
const hero=job=>({name:"test",look:{job,gender:"f"}});
function battle(t,{file,initial=defaults}={}){
  let at=0,roll=.5,arena;
  const start=()=>arena=createGuildWar({now:()=>at,random:()=>typeof roll==="function"?roll():roll,file,initial});
  start();
  t.after(()=>{arena.close();if(file)rmSync(dirname(file),{recursive:true,force:true});});
  function enter(seat,job="swordsman",build=soldier(),guild=seat,reconnect=false){
    const joined=arena.join(user(seat,guild),hero(job),build,arena.start,reconnect);
    assert.ok(joined.id,joined.error);
    let seq=0;
    const send=(fields={})=>arena.control(joined.id,{t:"native",life:joined.spawn[6],seq:++seq,...fields});
    send();
    return {...joined,send,cast:(skill,q,extra={})=>send({actions:[{skill,target:q?.id,life:q?.spawn[6],...extra}]}),
      hp:()=>arena.tick().entities.find(row=>row[0]===joined.id)[3]};
  }
  return {enter,get arena(){return arena;},tick:()=>arena.tick(),time:n=>{at=n;},roll:n=>{roll=n;},
    restart:patch=>{arena.close();if(patch)patch();start();}};
}
function journal(){
  const dir=mkdtempSync(join(tmpdir(),"siege-engine-"));
  return join(dir,"match.json");
}

test("all siege actions and issued basics have a finite combat profile and deterministic upgrade path",()=>{
  for(const id of [...Object.keys(WAR_ACTIONS),...Object.values(WAR_WEAPONS).map(w=>w.attack)]){
    const a=profiles[id];
    assert.ok(a.cd>0&&a.reach>=0&&a.damage>=0&&a.count>0,id);
    const kit=[id],levels={},loot={};
    for(let i=0;i<20;i++){
      const [card]=levelHand(931,i,kit,levels);
      assert.equal(card.id,id);
      assert.ok(card.upgrade.amount>0);
      addLevel(levels,card);
      const hand=chestHand(827,i,kit,loot);
      assert.equal(hand.length,3);
      assert.ok(hand.every(c=>Number.isFinite(c.value)));
      addChest(loot,hand[i%3]);
    }
  }
});
test("forged hit totals, healing, defense receipts and arbitrary rank/cooldown cannot change authoritative results",t=>{
  function run(tamper){
    const game=battle(t),a=game.enter("a"),b=game.enter("b");
    game.time(2300);
    const mixed=tamper?{hits:[[b.id,99999,1],[0,100000,0]],heal:9999,receipts:[[1,0]],support:[{src:"heal",heal:500}]}:{};
    a.send(mixed);
    assert.equal(b.hp(),b.spawn[3]);
    const reply=a.cast("bash",b,tamper?{damage:1e9,level:100,cd:0,crit:true,radius:99999}:{});
    b.send(mixed);
    const frame=game.tick();
    assert.ok(frame.entities[1][3]<b.spawn[3]);
    assert.equal(frame.hp,METAL_HP);
    assert.equal(frame.entities[0][3],a.spawn[3]);
    assert.equal(frame.events.filter(e=>e.kind==="hurt").length,1);
    assert.deepEqual(frame.events.find(e=>e.kind==="cast").cast.slice(0,2),["bash",1]);
    return {frame,reply};
  }
  assert.deepEqual(run(true),run(false));
});

test("a single skill has one server deadline across repeated packets, rejoin, build changes and restart",t=>{
  const file=journal(),g=battle(t,{file});
  let a=g.enter("a"),b=g.enter("b");g.time(2500);
  const deadline=a.cast("bash",b).cooldowns.bash;
  assert.ok(deadline>2500);
  for(let i=0;i<8;i++)a.cast("bash",b);
  assert.equal(g.tick().events.filter(e=>e.kind==="hurt").length,1);
  g.arena.leave(a.id);
  const other=soldier();other.gear.garment=1;
  a=g.enter("a","swordsman",other);
  assert.equal(a.progress.cooldowns.bash,deadline);
  a.cast("bash",b);
  assert.equal(g.tick().events.length,0);
  g.restart();
  a=g.enter("a","swordsman",other,"a",true);
  b=g.enter("b","swordsman",soldier(),"b",true);
  g.time(deadline-1);a.cast("bash",b);
  assert.equal(g.tick().events.length,0);
  g.time(deadline);a.cast("bash",b);
  assert.equal(g.tick().events.filter(e=>e.kind==="hurt").length,1);
});
test("server applies PvP setting, armor, shield, evasion and active Endure before the first frame",t=>{
  function damage({shield=0,endure=false,roll=.5,pvp=10}={}){
    const g=battle(t,{initial:{...defaults,pvp}}),a=g.enter("a");
    const kit=soldier();kit.gear.shield=shield;
    const b=g.enter("b","swordsman",kit);
    g.time(2500);
    if(endure)b.cast("endure");
    g.roll(roll);a.cast("bash",b);
    return b.spawn[3]-b.hp();
  }
  assert.equal(damage({pvp:0}),0);
  assert.equal(damage(),Math.round((300-6)*.94*80/93));
  assert.ok(damage({shield:1})>damage());
  assert.ok(damage({endure:true})<damage());
  assert.equal(damage({roll:.05}),0);
  assert.ok(damage({roll:.12})>0);
  assert.equal(damage({roll:.12,shield:1}),0);
});
test("Martyr pays 5% HP once per siege cast and adds two base damage per HP before mastery",t=>{
  const g=battle(t,{initial:{...defaults,pvp:10}});
  const paladin=g.enter("a","crusader",{...freshBuild("crusader"),advancedJob:"paladin",spec:0,
    talents:{"advanced_martyr.mastery":1},skills:["advanced_martyr"]});
  const target=g.enter("b"),nearby=g.enter("c");
  g.time(2500);
  paladin.cast("advanced_martyr",target);
  const spent=paladin.spawn[3]*.05;
  assert.equal(paladin.spawn[3]-paladin.hp(),spent);
  // The standard crusader has 132 ATK and 30 STR. Rank one adds 8% damage.
  const melee=(1+.045*((132+3*30)/15.46)**2)*1.25;
  const raw=Math.round((78+spent*2)*melee*1.08);
  assert.equal(target.spawn[3]-target.hp(),Math.round((raw*.1-6)*.94*80/93));
  assert.ok(nearby.hp()<nearby.spawn[3]);
});
test("same-guild healing, regeneration and cooldown use server time and never heal an enemy",t=>{
  const g=battle(t),a=g.enter("a"),b=g.enter("b");
  const priest=g.enter("c","acolyte",{...freshBuild("acolyte"),skills:["heal","blessing"]},"b");
  g.time(2500);a.cast("bash",b);b.cast("bash",a);
  const before=b.hp(),enemy=a.hp();
  b.send({heal:99999,receipts:[[1,0]]});
  assert.equal(b.hp(),before);
  priest.cast("heal");
  const after=b.hp();
  assert.ok(after>before&&after<b.spawn[3]);
  assert.ok(a.hp()<=enemy);
  priest.cast("heal");
  assert.equal(b.hp(),after);
  g.time(3500);
  assert.equal(b.hp(),after+7);
  g.time(100000);assert.equal(b.hp(),b.spawn[3]);
});
test("no cross-map, allied, protected, unlearned or stale-life damage and no multi-hit from repeated targets",t=>{
  const g=battle(t),a=g.enter("a"),b=g.enter("b"),ally=g.enter("c","swordsman",soldier(),"a");
  a.cast("bash",b);
  assert.equal(b.hp(),b.spawn[3]);
  g.time(2400);
  a.cast("meteor_storm",b);
  a.cast("bash",b,{life:0});
  a.cast("atk_bow",b);
  a.cast("bash",null,{target:0,life:0});
  assert.equal(g.tick().hp,METAL_HP);
  a.send({actions:Array(8).fill({skill:"magnum",target:b.id,life:1})});
  const frame=g.tick();
  assert.equal(frame.events.filter(e=>e.kind==="hurt").length,1);
  assert.equal(ally.hp(),ally.spawn[3]);
  g.roll(.99);const far=g.enter("far");
  g.time(5000);far.cast("bash",a);
  assert.equal(a.hp(),a.spawn[3]);
});
test("real monster contact uses server range, defense and attack timer without a host victim report",t=>{
  const file=journal(),g=battle(t,{file});
  g.enter("a");
  const snapshot=JSON.parse(readFileSync(file));
  // A fresh deterministic gate is chosen by the engine at the first tick.
  const seat=snapshot.seats[0][1];
  seat.x=64.5*32;seat.y=37.5*32;
  g.restart(()=>writeFileSync(file,JSON.stringify(snapshot)));
  const game=g,p=game.enter("a","swordsman",soldier(),"a",true);
  const mob=game.tick().entities.find(q=>q[0]<0);
  assert.deepEqual(mob.slice(1,3),[seat.x,seat.y]);
  game.time(2500);
  const hit=game.tick().events.find(e=>e.kind==="hurt");
  assert.equal(hit.from,mob[0]);
  assert.ok(hit.amount>0&&hit.amount<WAR_MONSTERS.orc_warrior.damage);
  const hp=p.hp();
  p.send({mobs:[[mob[0],mob[1],mob[2],0,p.id]],receipts:[[1,0]]});
  assert.equal(p.hp(),hp);
  p.cast("bash",null,{target:mob[0]});
  assert.ok(game.tick().entities.find(q=>q[0]===mob[0])[3]<mob[3]);
});

test("a real lethal cast awards one kill immediately without defender confirmation or replay",t=>{
  const g=battle(t,{initial:{...defaults,pvp:100}}),a=g.enter("a"),b=g.enter("b");
  g.time(2500);
  a.cast("bash",b);
  b.send({heal:1e6,receipts:[[1,0]],actions:[{skill:"endure"}]});
  a.cast("magnum",b);
  const frame=g.tick();
  const victim=frame.entities.find(row=>row[0]===b.id);
  assert.equal(victim[3],0);
  assert.ok(victim[5]>frame.at);
  assert.equal(frame.events.filter(e=>e.kind==="kill").length,1);
  assert.equal(g.arena.rank().find(row=>row.id==="a").kills,1);
});

test("two High Orc shields reflect exactly once, including when the attacker claims immunity",t=>{
  const g=battle(t,{initial:{...defaults,pvp:50}}),kit={...soldier(),cards:[4322]};
  const a=g.enter("a","swordsman",kit),b=g.enter("b","swordsman",kit);
  g.time(2500);
  a.cast("magnum",b,{immune:true});
  const injuries=g.tick().events.filter(e=>e.kind==="hurt");
  assert.deepEqual(injuries.map(e=>[e.from,e.to]),[[a.id,b.id],[b.id,a.id]]);
  assert.ok(injuries[1].amount<injuries[0].amount);
  assert.ok(a.hp()<a.spawn[3]&&b.hp()<b.spawn[3]);
});

test("the dragon cards ward and resist magic from players, and raise the two wizard fire spells",t=>{
  const wizard={spec:0,talents:{"wizard.0.s1":1}};
  const caster=(job,skill,cards=[])=>({...freshBuild(job),...job==="wizard"?wizard:{},skills:[skill],cards});
  // One hit on a target wearing `cards`. Only draw number `lucky` comes out as `low`.
  // The low PvP rate keeps the target alive, so its HP never caps the hit.
  function duel(cards,{job="mage",skill="firebolt",own,lucky=-1,low=.5}={}){
    const g=battle(t,{initial:{...defaults,pvp:20}});
    const a=g.enter("a",job,caster(job,skill,own)),c=g.enter("c",job,caster(job,skill,own));
    const b=g.enter("b","swordsman",{...soldier(),cards});
    const hit=(from,at)=>{
      g.time(at);
      from.cast(skill,b);
      const events=g.tick().events;
      return {hurt:events.filter(e=>e.kind==="hurt"&&e.from===from.id).reduce((n,e)=>n+e.amount,0),
        miss:events.some(e=>e.kind==="miss"&&e.to===b.id)};
    };
    let n=0;
    g.roll(()=>n++===lucky?low:.5);
    return {first:hit(a,2500),later:at=>hit(c,at)};
  }
  const plain=duel([]).first.hurt,resisted=duel([4386]).first.hurt;
  assert.ok(plain>0);
  assert.ok(Math.abs(resisted/plain-.9)<.02,JSON.stringify({plain,resisted}));
  // A melee hit is not magic.
  const melee={job:"swordsman",skill:"bash"};
  assert.equal(duel([4386],melee).first.hurt,duel([],melee).first.hurt);
  // The only draw that turns a hit into a miss just for the card's wearer is the card's own.
  const draws=(card,low,options)=>Array.from({length:14},(_,lucky)=>lucky).filter(lucky=>
    duel([card],{...options,lucky,low}).first.miss&&!duel([],{...options,lucky,low}).first.miss);
  const [ward]=draws(4386,.049),[spell]=draws(4384,.079);
  assert.ok(ward>=0&&spell>=0);
  assert.deepEqual([draws(4386,.05),draws(4384,.08),draws(4386,.049,melee),draws(4384,.079,melee)],[[],[],[],[]]);
  // Detardeurus stops the next caster too for two seconds. Hydrolancer stops one hit.
  assert.equal(duel([4386],{lucky:ward,low:.049}).later(4400).miss,true);
  assert.equal(duel([4386],{lucky:ward,low:.049}).later(4600).miss,false);
  assert.equal(duel([4384],{lucky:spell,low:.079}).later(4400).miss,false);
  // An untrained Meteor Storm stays below the arena's burst limit, which would hide the bonus.
  for(const [skill,factor] of [["meteor_storm",1.08],["firebolt",1]]){
    const fire=own=>duel([],{job:"wizard",skill,own}).first.hurt;
    assert.ok(Math.abs(fire([4380])/fire([])-factor)<.01,skill);
  }
});

test("Phendark's card drains 1% of melee hits on players, not ranged hits or the Emperium",t=>{
  function drain(card,skill,target){
    const g=battle(t,{initial:{...defaults,pvp:50}}),build={...soldier(),cards:card?[4329]:[]};
    const a=g.enter("a","swordsman",build),b=g.enter("b");
    g.time(2500);
    // The drain needs missing HP.
    b.cast("bash",a);
    g.tick();
    if(target==="metal")a.send({actions:[{skill,target:0}]});
    else a.cast(skill,b);
    const events=g.tick().events;
    const hurt=events.filter(e=>e.kind==="hurt"&&e.from===a.id).reduce((n,e)=>n+e.amount,0);
    return {hurt,heals:events.filter(e=>e.src==="phendark").map(e=>[e.to===a.id,e.amount/hurt])};
  }
  const melee=drain(true,"bash");
  assert.ok(melee.hurt>0);
  assert.equal(melee.heals.length,1);
  assert.ok(melee.heals[0][0]&&Math.abs(melee.heals[0][1]-.01)<.002,JSON.stringify(melee));
  assert.deepEqual(drain(false,"bash").heals,[]);
  assert.deepEqual(drain(true,"bash","metal").heals,[]);
});

test("a healing field uses server ticks and does not grant its effect to an enemy",t=>{
  const g=battle(t),a=g.enter("a"),b=g.enter("b");
  const ally=g.enter("c","acolyte",{...freshBuild("acolyte"),skills:["aqua_benedicta"]},"b");
  g.time(2500);
  a.cast("bash",b);
  ally.cast("aqua_benedicta");
  const before=b.hp();
  g.time(3499);
  assert.equal(g.tick().events.some(e=>e.src==="aqua_benedicta"),false);
  g.time(3500);
  const effects=g.tick().events.filter(e=>e.src==="aqua_benedicta");
  assert.deepEqual(effects.map(e=>e.to),[b.id]);
  assert.ok(b.hp()>before+7);
  g.time(9500);
  g.tick();
  g.time(10500);
  assert.equal(g.tick().events.some(e=>e.src==="aqua_benedicta"),false);
});

test("only the credited owner can redeem food, once, with a server-calculated amount",t=>{
  const file=journal(),g=battle(t,{file});
  g.enter("a");
  g.enter("b");
  g.arena.save();
  const snapshot=JSON.parse(readFileSync(file));
  for(const [id,seat] of snapshot.seats){
    seat.hp=100;
    if(id==="a")seat.food[-42]=true;
  }
  g.restart(()=>writeFileSync(file,JSON.stringify(snapshot)));
  const a=g.enter("a","swordsman",soldier(),"a",true),b=g.enter("b","swordsman",soldier(),"b",true);
  g.arena.collect(b.id,[],[-42]);
  g.arena.collect(a.id,[],[-1,{id:-42,amount:9999}]);
  assert.equal(b.hp(),100);
  assert.equal(a.hp(),100);
  g.arena.collect(a.id,[],[-42,-42]);
  const expected=Math.ceil(100+g.arena.roster().find(row=>row.id===a.id).mhp*.15*1.6);
  assert.equal(a.hp(),expected);
  g.arena.collect(a.id,[],[-42]);
  assert.equal(a.hp(),expected);
});

test("a seat can select each earned upgrade once and its cooldown bonus survives a restart",t=>{
  const file=journal(),g=battle(t,{file});
  const start=g.enter("a");
  assert.equal(g.arena.upgrade(start.id,0,0),false);
  assert.equal(g.arena.upgrade(start.id,0,0,"bash"),false);
  const snapshot=JSON.parse(readFileSync(file));
  const seat=snapshot.seats[0][1];
  snapshot.round.level=2;
  let choice=-1;
  for(let seed=0;seed<100&&choice<0;seed++){
    seat.rollSeed=seed;
    choice=levelHand(seed,0,start.progress.kit,{}).findIndex(c=>c.id==="bash"&&c.upgrade.aspect==="cd");
  }
  assert.ok(choice>=0);
  g.restart(()=>writeFileSync(file,JSON.stringify(snapshot)));
  let a=g.enter("a","swordsman",soldier(),"a",true);
  assert.equal(g.arena.upgrade(a.id,1,choice),false);
  assert.equal(g.arena.upgrade(a.id,0,3),false);
  assert.ok(g.arena.upgrade(a.id,0,choice));
  assert.ok(g.arena.upgrade(a.id,0,choice));
  assert.equal(g.arena.upgrade(a.id,0,(choice+1)%3),false);
  assert.equal(g.arena.upgrade(a.id,1,choice),false);
  g.restart();
  a=g.enter("a","swordsman",soldier(),"a",true);
  const b=g.enter("b");
  assert.deepEqual(a.progress.training,[choice]);
  g.time(2500);
  const enhanced=a.cast("bash",b).cooldowns.bash;
  assert.ok(enhanced>2500&&enhanced<b.cast("bash",a).cooldowns.bash);
});

test("an attack on the Emperium uses the server basic power, current epoch and server cooldown",t=>{
  const file=journal(),g=battle(t,{file});
  g.enter("a");
  const snapshot=JSON.parse(readFileSync(file));
  const seat=snapshot.seats[0][1];
  seat.x=CENTER.x;seat.y=CENTER.y+52;
  g.restart(()=>writeFileSync(file,JSON.stringify(snapshot)));
  const a=g.enter("a","swordsman",soldier(),"a",true);
  const attack=life=>a.cast("atk_sword",null,{target:0,life,damage:1e9});
  attack(1);
  assert.equal(g.tick().hp,METAL_HP);
  const until=attack(0).cooldowns.basic;
  const loss=METAL_HP-g.tick().hp;
  assert.ok(loss>0&&loss<100);
  g.time(until-1);attack(0);
  assert.equal(g.tick().hp,METAL_HP-loss);
  g.time(until);attack(0);
  assert.equal(g.tick().hp,METAL_HP-loss*2);
});

test("the level 20 deity must match an equipped skill or the issued basic and cannot be changed",t=>{
  const file=journal(),g=battle(t,{file});
  g.enter("a");
  const snapshot=JSON.parse(readFileSync(file));
  snapshot.round.level=20;
  g.restart(()=>writeFileSync(file,JSON.stringify(snapshot)));
  const a=g.enter("a","swordsman",soldier(),"a",true);
  assert.equal(g.arena.upgrade(a.id,null,null,"atk_bow"),false);
  assert.equal(g.arena.upgrade(a.id,null,null,"atk_sword"),true);
  assert.equal(g.arena.upgrade(a.id,null,null,"bash"),false);
  assert.equal(g.arena.progression(a.id).deity,"atk_sword");
});

test("the live socket replies with private timers and ignores client combat results",{timeout:10000},async t=>{
  const {createPartyServer}=await import("../server/party-server.mjs");
  const {WebSocket}=await import("ws");
  const {on,once}=await import("node:events");
  const {randomUUID}=await import("node:crypto");
  const tokens=new Map();
  let at=0;
  const arena=createGuildWar({now:()=>at,random:()=>.5});
  const server=createPartyServer({guildWar:{arena,redeem:token=>tokens.get(token)}});
  const url=await server.listen();
  t.after(()=>server.close());
  async function enter(name){
    const token=randomUUID();
    tokens.set(token,user(name));
    const ws=new WebSocket(url.replace("http:","ws:")+"/guild-war/socket",{origin:"http://localhost:8214"});
    const messages=on(ws,"message");
    async function read(type,filter=()=>true){
      for(;;){
        const {value:[data]}=await messages.next();
        const packet=JSON.parse(data);
        assert.notEqual(packet.t,"error",packet.error);
        if(type===packet.t&&filter(packet))return packet;
      }
    }
    await once(ws,"open");
    const send=packet=>ws.send(JSON.stringify(packet));
    send({t:"join",v:WAR_PROTOCOL,token,start:0,profile:hero("swordsman"),build:soldier()});
    const {me,spawn}=await read("welcome");
    let seq=0;
    const frame=fields=>send({t:"native",seq:++seq,life:spawn[6],...fields});
    frame({});
    await read("frame",p=>p.entities.some(row=>row[0]===me&&row[8]));
    return {me,frame,read,spawn};
  }
  const a=await enter("a"),b=await enter("b");
  at=2500;
  const attack=()=>a.frame({actions:[{skill:"bash",target:b.me,life:b.spawn[6],cd:0,damage:1e8}],hits:[[0,1e9,0]]});
  attack();
  const first=await a.read("timers");
  assert.ok(first.cooldowns.bash>at);
  attack();
  assert.deepEqual(await a.read("timers"),first);
  b.frame({heal:1e6,receipts:[[1,0]],evade:true});
  const state=await b.read("frame",p=>p.events.some(e=>e.kind==="hurt"));
  assert.equal(state.events.filter(e=>e.kind==="hurt").length,1);
  assert.equal(state.hp,METAL_HP);
  assert.equal(state.entities.find(row=>row[0]===b.me)[3],b.spawn[3]-Math.round((300-6)*.94*80/93));
  assert.equal(state.cooldowns,undefined);
  assert.equal(state.progress,undefined);
});

test("an evaded attack cannot trigger a stun and only an equipped card can speed up a basic",t=>{
  const g=battle(t);
  const a=g.enter("a","swordsman",{...soldier(),cards:[4017,4142]}),b=g.enter("b");
  g.time(2500);g.roll(0);
  const fast=a.cast("atk_sword",b).cooldowns.basic;
  const events=g.tick().events;
  assert.ok(events.some(e=>e.kind==="miss"&&e.to===b.id));
  assert.ok(!events.some(e=>e.kind==="hurt"||e.kind==="control"));
  const normal=b.cast("atk_sword",a,{basicAttackSpeed:100,haste:100}).cooldowns.basic;
  assert.ok(fast>2500&&normal>fast);
});
