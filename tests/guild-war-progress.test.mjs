import {createLedger} from "./fixtures/guild-war-ledger.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import {mkdtempSync,rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {freshBuild,warXpNext,guaranteedChests,chestLimit,HOUR,CELL,METAL_HP} from "../ro-survivors-frontend-2026-12-02/standalone-guild-war-rules.js";
import {warProgress} from "../ro-survivors-frontend-2026-12-02/standalone-guild-war-progress.js";

const hero={name:"冒險者",look:{job:"swordsman",gender:"m"}};
const kit={...freshBuild("swordsman"),skills:["bash","magnum","endure","shield_bash"]};
const user=seat=>({seat,guild:seat,name:seat,emblem:1});
function room(file){
  let now=1,seq=0;
  const make=()=>createLedger({now:()=>now,random:()=>0,file});
  let arena=make();
  const enter=name=>arena.join(user(name),hero,kit,arena.start);
  const killer=enter("a");
  function kill(){
    // Walk out of the northwest corner before targeting the far gate.
    if(!seq){
      now+=500;
      arena.control(killer.id,{t:"native",seq:++seq,life:1,x:killer.spawn[1],y:killer.spawn[2]+5*CELL});
    }
    for(let i=0;i<6;i++){
      now+=2000;
      const monster=arena.roster().find(row=>row.id<0);
      arena.resolve(killer.id,{t:"native",seq:++seq,life:1,hits:monster?[[monster.id,3000,0]]:[]});
      const slain=arena.tick().events.find(e=>e.kind==="slain");
      if(slain)return slain.id;
    }
    assert.fail("expected a confirmed kill");
  }
  return {get arena(){return arena;},killer,kill,enter,
    advance(ms){now+=ms;},
    restart(){arena=make();seq=0;return enter("a");},
    nextHour(){now=HOUR;arena.tick();}};
}

test("one physical gem advances the shared bar once, only on its killer's pickup",()=>{
  const {arena,enter,killer,kill}=room();
  const other=enter("b"),mob=kill();
  assert.equal(arena.status().level,1);
  arena.collect(other.id,[mob]);
  arena.collect(killer.id,[50000,-1000,"-1",null,{},0]);
  assert.equal(arena.status().exp,0);
  assert.equal(arena.collect(killer.id,Array(65).fill(mob)),false);
  assert.ok(arena.collect(killer.id,[mob,mob]));
  const state=arena.status();
  assert.equal(state.level,3);
  assert.equal(state.exp,20-warXpNext(1)-warXpNext(2));
  assert.equal(arena.tick().level,3);
  arena.collect(killer.id,[mob]);
  assert.equal(arena.status().exp,state.exp);
  assert.equal(arena.status().level,state.level);
  assert.ok(!JSON.stringify([arena.status(),arena.roster(),arena.tick()]).match(/picks|rollSeed|rollKit|gems|boxes/));
});

test("capture resets shared growth and loot, allowing a new build for the same guild",t=>{
  const dir=mkdtempSync(join(tmpdir(),"war-break-"));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const sim=room(join(dir,"round.json")),a=sim.killer;
  const arena=sim.arena;
  const spare=sim.kill();
  arena.collect(a.id,[sim.kill(),sim.kill(),sim.kill()]);
  assert.equal(arena.status().level,5);
  const b=sim.enter("b"),absent=sim.enter("gone");
  assert.equal(arena.pickChest(a.id,0,1),1);
  assert.equal(arena.pickChest(absent.id,0,2),2);
  arena.leave(absent.id);
  for(let seq=1;seq<=Math.ceil(METAL_HP/3000);seq++){
    sim.advance(2000);
    arena.resolve(b.id,{t:"native",life:b.spawn[6],seq,hits:[[0,3000,0]]});
  }
  assert.equal(arena.status().epoch,1);
  assert.equal(arena.status().level,5);
  assert.equal(arena.collect(a.id,[spare]),true);
  assert.equal(arena.pickChest(a.id,0,1),1);
  assert.equal(sim.enter("late").error,"restarting");
  sim.advance(5000);
  assert.equal(arena.tick().level,1);
  assert.deepEqual(arena.roster(),[]);
  assert.equal(arena.collect(a.id,[spare]),false);
  assert.equal(arena.status().level,1);
  assert.equal(arena.status().exp,0);
  assert.equal(arena.status().previous,null);
  assert.equal(arena.rank().find(row=>row.id==="b").captures,1);
  const revised={...kit,skills:[...kit.skills].reverse()};
  assert.equal(arena.join(user("b"),hero,revised,0).id,b.id);
  assert.equal(arena.join(user("b"),hero,kit,0).error,"locked");
  assert.equal(arena.join({...user("a"),guild:"b"},hero,kit,0).error,"switched");
  assert.deepEqual(sim.enter("gone"),{error:"defender_priority",retryAfterMs:5000});
  arena.close();
  sim.advance(5000);
  const back=sim.restart(),again=sim.arena;
  assert.equal(again.status().holder,"b");
  for(const p of [back,sim.enter("gone"),sim.enter("b")]){
    assert.deepEqual(p.picks,[]);
    assert.equal(again.pickChest(p.id,0,1,spare),null);
    assert.equal(p.spawn[5],0);
  }
  assert.ok(again.collect(back.id,[spare]));
  assert.equal(again.status().exp,0);
  assert.equal(again.status().level,1);
  again.close();
});

test("every fifth shared level raises the guarantee and paid ceiling, never personal level",()=>{
  for(const [level,floor] of [[1,0],[4,0],[5,1],[10,2],[30,6],[35,7],[50,10],[80,16]]){
    assert.equal(guaranteedChests(level),floor);
    assert.equal(chestLimit(level),floor+2);
  }
});

test("a party joining at level five gets separate chest choices even after swapping entry order",()=>{
  const sim=room();
  sim.arena.collect(sim.killer.id,[sim.kill(),sim.kill(),sim.kill()]);
  const entry=seat=>({user:{...user(seat),guild:"team"},profile:hero,build:kit});
  const join=(...seats)=>sim.arena.joinParty(seats.map(entry),sim.arena.start).joined;
  const [b,c]=join("b","c");
  assert.equal(sim.arena.status().level,5);
  assert.equal(sim.arena.pickChest(b.id,0,2),2);
  assert.equal(sim.arena.pickChest(c.id,0,0),0);
  sim.arena.leave(b.id);
  sim.arena.leave(c.id);
  const revised={...entry("b"),build:{...kit,skills:["bash"],cards:[4147]}};
  const [againC,againB]=sim.arena.joinParty([entry("c"),revised],sim.arena.start).joined;
  assert.equal(sim.arena.joinParty([entry("c"),entry("b")],sim.arena.start).error,"locked");
  assert.deepEqual([againC.rollSeed,againC.picks],[c.rollSeed,[0]]);
  assert.deepEqual([againB.rollSeed,againB.picks],[b.rollSeed,[2]]);
  assert.deepEqual(againB.rollKit,b.rollKit);
  assert.equal(sim.arena.pickChest(againB.id,0,1),2);
  assert.equal(sim.arena.pickChest(againC.id,0,1),0);
});

test("paid chest proof, replay protection, vacant seat catch-up, restart and hourly reset",t=>{
  const dir=mkdtempSync(join(tmpdir(),"ro-war-level-"));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const sim=room(join(dir,"round.json")),a=sim.killer;
  const boxes=[sim.kill(),sim.kill(),sim.kill()];
  const b=sim.enter("b");
  const pick=(index,choice,box)=>sim.arena.pickChest(a.id,index,choice,box);
  assert.equal(pick(0,3,boxes[0]),null);
  assert.equal(pick(0,1),null);
  assert.equal(sim.arena.pickChest(b.id,0,2,boxes[0]),null);
  assert.equal(pick(0,1,boxes[0]),1);
  assert.equal(pick(0,0,boxes[0]),1);
  assert.equal(pick(1,0,boxes[0]),null);
  assert.equal(pick(1,2,boxes[1]),2);
  assert.equal(pick(2,0,boxes[2]),null);
  sim.arena.collect(a.id,boxes);
  assert.equal(sim.arena.status().level,5);
  assert.equal(pick(2,0,boxes[2]),0);
  assert.equal(sim.arena.pickChest(b.id,0,1),1);
  assert.equal(sim.arena.pickChest(b.id,1,0),null);
  const late=sim.enter("late");
  assert.equal(sim.arena.pickChest(late.id,0,2),2);
  assert.equal(sim.arena.pickChest(late.id,1,0),null);
  sim.arena.leave(a.id);
  assert.deepEqual(sim.enter("a").picks,[1,2,0]);
  const restored=sim.restart();
  assert.deepEqual(restored.picks,[1,2,0]);
  assert.equal(restored.rollSeed,a.rollSeed);
  assert.equal(sim.arena.status().level,5);
  assert.equal(pick(0,2),1);
  const newId=sim.kill();
  assert.ok(!boxes.includes(newId));
  sim.nextHour();
  assert.equal(sim.arena.status().level,1);
  assert.equal(sim.arena.status().exp,0);
  assert.deepEqual(sim.enter("a").picks,[]);
  assert.equal(pick(0,1,newId),null);
  sim.arena.collect(a.id,[newId]);
  assert.equal(sim.arena.status().level,1);
});

function client(level=1,picks=[]){
  const sent=[],items=[],paid=[];
  const g={level:1,stats:{expMult:1},state:"playing",player:{dead:false},guildWar:{},pickups:[],
    pendingLevelUps:0,chestsOpened:0,zeny:200,events:{onChest(cards){g.hand=cards;}},
    choose(){},setSkillDeity(){},recomputeStats(){},leveledUp(){},openLevelUp(){},chestOpts(){return {};},
    dropPickup(kind,x,y,value){g.pickups.push({kind,x,y,value});},
    collect(p){g.gainExp(p.value);},
    chestCost(){return 30;},
    tryOpenChest(box){
      const cost=g.chestCost();
      if(g.zeny<cost)return;
      paid.push(cost);g.zeny-=cost;g.openingChest=box;
      const cards=g.rollChest();
      g.chestsOpened++;g.state="levelup";g.events.onChest(cards,cost);
    },
    chooseChest(choice){items.push(choice);g.openingChest.dead=true;g.hand=null;g.state="playing";},
  };
  const native={rewardMonster(game,m,chest){
    game.dropGem(1,1,20);game.dropGem(2,1,20);chest();
  }};
  const session={level,exp:0,picks:[...picks],rollSeed:99,rollKit:["atk_sword"],progress:{kit:["atk_sword"],training:[],bonus:0,personalXP:0}};
  const growth=warProgress(g,session,native,msg=>sent.push(msg));
  return {g,growth,sent,items,paid};
}

test("a late player gets all upgrade choices, private XP caps at +5, no duplicate or banked levels",()=>{
  const {g,growth}=client(30);
  assert.deepEqual([g.level,g.pendingLevelUps,g.zeny],[30,29,200]);
  g.gainExp(100000);
  assert.equal(g.level,30);
  growth.receive({t:"gems",ids:[],bonus:5,personalXP:0});
  assert.deepEqual([g.level,g.pendingLevelUps,growth.personalXP],[35,34,0]);
  growth.sync({level:35,exp:3});
  growth.sync({level:35,exp:3});
  growth.sync({level:30,exp:0});
  assert.deepEqual([g.level,g.pendingLevelUps,g.exp,growth.bonus,growth.floor],[40,39,3,5,7]);
  assert.equal(growth.limit,9);
});

test("free catch-up never consumes the ground box and two advances spend Zeny only once",()=>{
  const {g,growth,paid,sent,items}=client(30);
  const ground={warBox:-7};
  g.pendingLevelUps=0;
  g.tryOpenChest(ground);
  assert.equal(g.chestsOpened,0);
  for(let n=0;n<8;n++){
    if(n<6)growth.update();else g.tryOpenChest({warBox:-n});
    g.chooseChest(g.hand[1]);
    g.chooseChest(g.hand[2]);
    assert.equal(items.length,n);
    growth.receive({t:"chest",index:n,choice:1});
    growth.receive({t:"chest",index:n,choice:1});
    assert.equal(items.length,n+1);
  }
  assert.equal(sent.length,8);
  assert.deepEqual(paid,[0,0,0,0,0,0,30,30]);
  const extra={warBox:-20};
  g.tryOpenChest(extra);
  assert.equal(extra.dead,undefined);
  assert.equal(g.zeny,140);
  growth.sync({level:35,exp:0});
  g.pendingLevelUps=0;
  growth.update();
  assert.equal(g.chestsOpened,8);
  g.tryOpenChest(extra);
  assert.equal(g.chestsOpened,9);
  assert.equal(g.zeny,110);
});

test("a reconnect recovers an accepted choice without a second spend and a new visit replays only earned slots",()=>{
  const {g,growth,items}=client(5);
  g.pendingLevelUps=0;
  growth.update();
  g.chooseChest(g.hand[2]);
  growth.reconnect({progress:{bonus:0,personalXP:0,training:[]},picks:[2]});
  assert.equal(items.length,1);
  const fresh=client(5,[2,1]);
  fresh.g.pendingLevelUps=0;
  fresh.growth.update();fresh.growth.update();
  assert.deepEqual(fresh.items,items);
  assert.equal(fresh.g.zeny,200);
  fresh.g.tryOpenChest({warBox:-30});
  assert.equal(fresh.g.zeny,170);
  assert.equal(fresh.items.length,2);
  assert.equal(fresh.sent.length,0);
});

test("only the base gem contributes to shared XP and unacknowledged pickups survive reconnect",()=>{
  const {g,growth,sent}=client();
  growth.reward({x:1,y:2},{id:-1,chest:true,food:true});
  assert.deepEqual(g.pickups.map(p=>p.kind),["gem_red","meat","chest"]);
  assert.equal(g.pickups[2].warBox,-1);
  g.collect(g.pickups[0]);g.collect(g.pickups[1]);
  growth.update();growth.update();
  assert.deepEqual(sent,[{t:"gems",ids:[-1],food:[-1]}]);
  growth.reconnect({progress:{bonus:0,personalXP:0,training:[]},picks:[]});
  growth.update();
  assert.equal(sent.length,2);
  growth.receive({t:"gems",ids:[-1],food:[-1],bonus:1,personalXP:7});
  assert.equal(growth.personalXP,7);
  growth.update();
  assert.equal(sent.length,2);
});

test("a renamed basic keeps the issued identity for both upgrades and deity selection",()=>{
  const {g,sent}=client(20);
  g.basicAttack="infused";
  const [card]=g.rollChoices();
  assert.equal(card.id,g.basicAttack);
  g.choose(card);
  g.setSkillDeity(g.basicAttack);
  assert.deepEqual(sent,[{t:"upgrade",index:0,choice:0},{t:"upgrade",deity:"atk_sword"}]);
});
