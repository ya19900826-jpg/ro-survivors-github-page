import test from "node:test";
import assert from "node:assert/strict";
import {mayaReplicaHp,capturePendingPartyDamage,takePendingPartyDamage,createSharedPartyLoot,partyExtraGemChance,partySpawnExtras,partyBossTimers,restorePartyWaveStats,
  createPartyEggs,partyBossRewards,recordPartyJewel,syncPartyBossRewards} from "../ro-survivors-frontend-2026-12-02/standalone-party-combat.js";
import {restoreBossFury,bossAttackRate} from "../ro-survivors-frontend-2026-12-02/standalone-boss-fury.js";
import {validateBattleData} from "../ro-survivors-frontend-2026-12-02/standalone-party-protocol.js";
import {KNIGHTS_STAGE,ALICE_EGG} from "../ro-survivors-frontend-2026-12-02/standalone-glast-heim.js";

function jewelParty(patch={}) {
  return {
    standaloneParty:{},localStageLoot:true,script:{},itemTier:()=>3,runJewels:[],pickups:[],
    spawnJewelPickup(x,y,jewel){
      const drop={x,y,jewel};
      this.pickups.push(drop);
      recordPartyJewel(this,drop);
    },
    ...patch,
  };
}

test("reconnecting to a tier 3 expedition restores even identical rolls exactly once",()=>{
  const host=jewelParty(),mate=jewelParty();
  host.spawnJewelPickup(100,200,"g.str.2");
  const early=partyBossRewards(host);
  host.spawnJewelPickup(100,200,"g.str.2");
  host.pickups.length=0;
  const latest=partyBossRewards(host);
  syncPartyBossRewards(mate,latest);
  syncPartyBossRewards(mate,early);
  syncPartyBossRewards(mate,latest);
  assert.deepEqual(mate.runJewels,["g.str.2","g.str.2"]);
  assert.equal(mate.pickups.length,2);
  assert.ok(mate.pickups.every(drop=>drop.partyJewel));
  assert.deepEqual(partyBossRewards(mate),latest);
  assert.equal(early.jewels.length,1);
});

test("party jewel snapshots only accept green drops with bounded coordinates and counts",()=>{
  const row=["g.luk.4",120,200];
  for(const packet of [{k:"mobs",n:[],u:[],d:[],g:[]},{k:"win",secs:10},{k:"over",win:true}]){
    assert.ok(validateBattleData(packet));
    assert.ok(validateBattleData({...packet,jewels:[row]}));
    for(const jewels of [null,{},[null],[["r.bash.1",0,0]],[["g.str.5",0,0]],[["g.luk.4",1e8,0]],[row,[]],Array(33).fill(row)]){
      assert.equal(validateBattleData({...packet,jewels}),false);
      const game=jewelParty();
      syncPartyBossRewards(game,{...packet,jewels});
      assert.deepEqual(game.runJewels,[]);
    }
  }
  for(const patch of [{standaloneParty:null},{localStageLoot:false},{pvp:{}},{serverDrops:true},{itemTier:()=>2}]){
    const game=jewelParty(patch);
    syncPartyBossRewards(game,{jewels:[row]});
    assert.deepEqual(game.runJewels,[]);
    assert.deepEqual(partyBossRewards(game),{});
  }
});

test("a reconnect preserves Geffen boss HP, phase and remaining timers on the local clock",()=>{
  const host={time:600},guest={time:2,script:{},itemTier:()=>4};
  const def={id:"doppelganger",boss:"mvp",bossMelee:{interval:1.4}};
  for(const [hp,burst,rate] of [[700,null,2],[500,.25,4],[300,0,4]]){
    const source={def,tierFury:burst!==null,furyUntil:600+burst,frenzyUntil:603,frenzyReadyAt:608,attackCd:.75};
    const row=[1,def.id,0,1000,10,20,hp,...partySpawnExtras(host,source)];
    assert.ok(validateBattleData({k:"mobs",n:[row],u:[],d:[],g:[]}));
    const copy={def,hp,maxHp:1000,damage:70,speedMult:1};
    assert.equal(restoreBossFury(guest,copy,partyBossTimers(row)),burst??0);
    assert.deepEqual([copy.hp,bossAttackRate(copy),copy.damage],[hp,rate,burst===null?70:140]);
    assert.deepEqual([copy.frenzyUntil,copy.frenzyReadyAt,copy.attackCd],[5,10,.75]);
  }
  assert.deepEqual(partySpawnExtras(host,{def:{id:"baphomet_jr"},summonPower:3}),[3]);
  assert.deepEqual(partySpawnExtras(host,{def:{id:"dark_lord",boss:"mvp"}}),[]);
});

test("Chivalry replicas retain wave damage and gem scaling without baking in temporary buffs",()=>{
  const game={script:KNIGHTS_STAGE},def={id:"raydric_archer"};
  const row=[1,def.id,0,7500,100,100,7500,...partySpawnExtras(game,{def,damage:240,t3Dmg:192,gemMult:1.6})];
  const packet={k:"mobs",n:[row],u:[],d:[],g:[],rareMobRolled:true};
  assert.ok(validateBattleData(packet));
  assert.equal(validateBattleData({...packet,rareMobRolled:"yes"}),false);
  const copy={def,damage:38,gemMult:1};
  restorePartyWaveStats(game,copy,row);
  assert.deepEqual(copy,{def,damage:192,gemMult:1.6});
  assert.deepEqual(partySpawnExtras(game,copy),row.slice(7));
  assert.deepEqual(partySpawnExtras({script:{}},copy),[]);
});

test("an Alice owner can still host the egg drop for a teammate missing the rare pet",()=>{
  const pets={alice:{egg:ALICE_EGG}};
  const host={script:KNIGHTS_STAGE,noEgg:new Set(["alice"]),runEggs:[]};
  const mate={script:KNIGHTS_STAGE,noEgg:new Set(),runEggs:[]};
  const owner=createPartyEggs(host,pets),guest=createPartyEggs(mate,pets);
  assert.deepEqual(owner.needed,[]);
  assert.deepEqual(guest.needed,[ALICE_EGG]);
  host.coop={mates:new Map([[2,{needEggs:guest.needed}]])};
  assert.ok(owner.canDrop(ALICE_EGG));
  assert.equal(owner.accept(ALICE_EGG),false);
  assert.ok(guest.accept(ALICE_EGG));
  assert.equal(owner.canDrop(ALICE_EGG),false);
});

test("any member missing the pet enables the roll, and only those members hatch the shared egg",()=>{
  const pets={poring:{egg:9001},garm:{egg:9150},dark_snake_lord:{egg:9148}};
  for(const owned of [[true,false,false],[false,true,false],[false,false,false],[true,true,true]]){
    const players=owned.map(hasPet=>{
      const game={
        script:{waves:[{pool:["cookie_xmas","garm_baby"]}],bosses:[],rare:{id:"garm"}},
        noEgg:new Set(hasPet?["garm"]:[]),runEggs:[],
        netGot(kind,value,ref){assert.equal(kind,"egg");this.runEggs.push(ref);},
      };
      game.partyEggs=createPartyEggs(game,pets);
      assert.deepEqual(game.partyEggs.needed,hasPet?[]:[9150],"only request pets from this stage");
      return {game,loot:createSharedPartyLoot(game)};
    });
    for(const p of players){
      p.game.coop={mates:new Map(players.filter(m=>m!==p).map((m,i)=>[i,{needEggs:m.game.partyEggs.needed}]))};
      assert.equal(p.game.partyEggs.canDrop(9150),!owned.every(Boolean),"host choice does not affect eligibility");
    }
    if(owned.every(Boolean))continue;
    const receipt={id:"first",kind:"egg",ref:9150};
    const host=players[0];
    host.game.partyEggs.dropped.add(9150);
    assert.equal(host.game.partyEggs.canDrop(9150),false,"uncollected egg locks further rolls");
    let saves=0;
    host.loot.send({shareLoot:()=>true},receipt);
    assert.equal(host.loot.deferSettlement(()=>saves++),true);
    for(const [i,p] of players.entries()){
      p.loot.receive(receipt);
      p.loot.receive({...receipt,id:"second"});
      assert.deepEqual(p.game.runEggs,owned[i]?[]:[9150]);
      assert.equal(p.game.partyEggs.canDrop(9150),false,"a new host remembers a replayed receipt");
    }
    assert.equal(saves,1,"a host who already owns the pet can still finish");
  }
});

test("a party member only advertises a bounded list of egg item IDs",()=>{
  const me={k:"me",x:1,y:2,f:0,hp:10,mhp:10};
  assert.ok(validateBattleData(me),"older clients omit the list");
  for(const needEggs of [[],[9001,9148,9150]])assert.ok(validateBattleData({...me,needEggs}));
  for(const needEggs of [null,{},["9150"],[0],[1.5],[1e7],Array(33).fill(9001)])
    assert.equal(validateBattleData({...me,needEggs}),false);
});

test("each participant receives one full copy and reconnect receipts cannot duplicate it",()=>{
  const players=Array.from({length:3},()=>{
    const awards=[],game={netGot:(...args)=>awards.push(args)};
    return {awards,loot:createSharedPartyLoot(game)};
  });
  for(const kind of ["loot","card","egg","meat"]){
    const receipt={id:'shared-'+kind,kind,ref:1101,quality:2,value:10,src:'poring'};
    for(const player of players){
      assert.equal(player.loot.receive(receipt),true);
      assert.equal(player.loot.receive({...receipt}),false);
      assert.deepEqual(player.awards.at(-1).slice(0,4),[kind,10,1101,2]);
      assert.deepEqual(player.awards.at(-1)[4],{sharedPartyLoot:true},"shared drops use the non-blocking corner feed");
    }
  }
  assert.deepEqual(players.map(player=>player.awards.length),[4,4,4]);
});

test("settlement waits for every pending reward, even with reordered and replayed receipts",t=>{
  t.mock.timers.enable({apis:["setTimeout"]});
  const inventory=[],writes=[];
  const loot=createSharedPartyLoot({netGot:(_kind,_value,ref)=>inventory.push(ref)});
  const link={shareLoot:()=>true};
  const card={id:"first",kind:"card",ref:4204};
  const second={...card,id:"second"};
  const gear={id:"gear",kind:"loot",ref:1101};
  const egg={id:"egg",kind:"egg",ref:9148};
  for(const drop of [card,second,gear,egg])assert.ok(loot.send(link,drop));
  loot.receive(gear);
  const save=()=>writes.push([...inventory]);
  assert.equal(loot.deferSettlement(save),true);
  assert.equal(loot.deferSettlement(()=>assert.fail("second settlement")),true);
  loot.receive(second);
  loot.receive({...second});
  loot.receive(egg);
  t.mock.timers.tick(1000);
  assert.deepEqual(writes,[]);
  loot.receive(card);
  loot.receive({...card});
  t.mock.timers.tick(60000);
  assert.deepEqual(writes,[[1101,4204,9148,4204]]);
  assert.equal(loot.deferSettlement(save),false);
});

test("failed sends, healing and synchronous receipts never delay the results",()=>{
  const awards=[],loot=createSharedPartyLoot({netGot:(_kind,_value,ref)=>awards.push(ref)});
  const card={id:"local",kind:"card",ref:4204};
  assert.equal(loot.send({shareLoot:()=>false},{...card,id:"offline"}),false);
  loot.send({shareLoot:()=>true},{id:"heal",kind:"meat",value:20});
  loot.send({shareLoot:d=>loot.receive(d)},card);
  assert.equal(loot.deferSettlement(()=>assert.fail()),false);
  assert.deepEqual(awards,[4204]);
});

test("a missing receipt cannot stall settlement forever or award an unconfirmed card",t=>{
  t.mock.timers.enable({apis:["setTimeout"]});
  const loot=createSharedPartyLoot({netGot:()=>assert.fail("unconfirmed reward")});
  let writes=0;
  loot.send({shareLoot:()=>true},{id:"lost",kind:"card",ref:4204});
  assert.equal(loot.deferSettlement(()=>writes++),true);
  t.mock.timers.tick(60000);
  assert.equal(writes,1);
  assert.equal(loot.deferSettlement(()=>assert.fail()),false);
});

test("a reconnect keeps the save pending until replay or a terminal disconnect",t=>{
  t.mock.timers.enable({apis:["setTimeout"]});
  for(const replay of [true,false]){
    const cards=[],writes=[];
    const loot=createSharedPartyLoot({netGot:(_kind,_value,ref)=>cards.push(ref)});
    const card={id:"last",kind:"card",ref:4204};
    loot.send({shareLoot:()=>true},card);
    loot.deferSettlement(()=>writes.push([...cards]));
    loot.connection("offline");
    t.mock.timers.tick(60000);
    assert.deepEqual(writes,[]);
    if(replay){
      loot.connection("online");
      loot.receive(card);
    }else loot.connection("fatal");
    t.mock.timers.tick(60000);
    assert.deepEqual(writes,replay?[[4204]]:[[]]);
  }
});

test("tearing down a battle cancels its pending save",t=>{
  t.mock.timers.enable({apis:["setTimeout"]});
  const loot=createSharedPartyLoot({netGot(){}});
  loot.send({shareLoot:()=>true},{id:"old",kind:"card",ref:4204});
  assert.equal(loot.deferSettlement(()=>assert.fail("stale settlement")),true);
  loot.close();
  t.mock.timers.tick(60000);
});

test("host echoes cannot erase local damage before the next outgoing hit report",()=>{
  const enemy={hp:90,netHp:100,dead:false};
  capturePendingPartyDamage(enemy);
  enemy.hp=Math.min(enemy.hp,100);enemy.netHp=enemy.hp;
  capturePendingPartyDamage(enemy);
  enemy.hp=Math.min(enemy.hp,100);enemy.netHp=enemy.hp;
  assert.equal(takePendingPartyDamage(enemy),10);
  assert.equal(takePendingPartyDamage(enemy),0,"the preserved hit is reported once");
});

test("multiple local hits survive intervening host damage and a local kill",()=>{
  const enemy={hp:90,netHp:100,dead:false};
  capturePendingPartyDamage(enemy);enemy.hp=80;enemy.netHp=80;
  enemy.hp-=5;
  assert.equal(takePendingPartyDamage(enemy),15);
  enemy.hp=0;enemy.dead=true;
  capturePendingPartyDamage(enemy);
  assert.equal(takePendingPartyDamage(enemy),75);
  assert.equal(takePendingPartyDamage(enemy),0);
});

test("a delayed Maya snapshot at double speed cannot imitate a burrow after a large local hit",()=>{
  const enemy={maxHp:1000,hp:700,netHp:700};
  enemy.hp-=200;
  capturePendingPartyDamage(enemy);
  enemy.hp=mayaReplicaHp(enemy,700,false);
  assert.equal(enemy.hp,500);
  assert.equal(takePendingPartyDamage(enemy),200);
  assert.equal(mayaReplicaHp(enemy,500,false),500);
  assert.equal(mayaReplicaHp(enemy,1000,true),1000);
  assert.equal(mayaReplicaHp({hp:100,maxHp:1000,wbHostHp:200},1000,false),1000);
});

test("each player's Stem Worm cards count once regardless of battle host",()=>{
  for(const [cards,expected] of [
    [[0,0],0], [[4,0],.2], [[4,4],.4], [[1,2,4],7/30], [[4,4,4],.4],
  ]){
    for(const [host,count] of cards.entries()){
      const mates=new Map();
      for(const [id,n] of cards.entries())if(id!==host)mates.set(id,{avatar:{player:{}},stemWormPct:n*10});
      const own=count*.1;
      assert.equal(partyExtraGemChance({extraGemChance:own,ext:{stemWormChance:own}},mates),expected);
    }
  }
});

test("Stem Worm follows the shared EXP roster without averaging Steal",()=>{
  const stats={extraGemChance:.4+.06,ext:{stemWormChance:.4}};
  const mates=new Map([[1,{avatar:{player:{}},stemWormPct:20}],[2,{avatar:{player:null},stemWormPct:40}]]);
  const check=bonus=>assert.ok(Math.abs(partyExtraGemChance(stats,mates)-(.06+bonus))<1e-12);
  check(.3);
  mates.delete(1);
  check(.4);
  mates.set(1,{avatar:{player:{}}}); // A client without the optional card field.
  check(.2);
  mates.get(1).stemWormPct=40;
  check(.4);
});
