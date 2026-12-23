import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { DARK_LORD_RAID, PARTY_STAGES, RAID_TRIP, validatePartyTrip } from "../ro-survivors-frontend-2026-12-02/standalone-party-protocol.js";
import { DarkLordRaid, darkLordStage, raidSkills, SHIELD_HP } from "../ro-survivors-frontend-2026-12-02/standalone-dark-lord-raid.js";

function fixture(me=1, options, ids=[1,2,3]) {
  const boss = {def:{id:"dark_lord"}, damage:darkLordStage().bossStats.dark_lord.damage, setState(){}};
  const mates = new Map(ids.filter(id=>id!==me).map(id=>[id,{avatar:{name:String(id),player:{}},hp:100}]));
  const impacts = [];
  const game = {
    standaloneParty:{room:{members:ids.map(mid=>({mid}))}},
    player:{}, bosses:[boss], time:0, buffs:new Map(), coop:{me, mates, replica:me!==1, started:true},
    hurtPlayer:amount=>impacts.push(amount), state:"playing",
  };
  const raid = new DarkLordRaid(game, {}, options);
  const advance = seconds=>{
    for(let i=0;i<Math.round(seconds*20);i++) {
      game.time+=.05;
      raid.update(game,.05);
    }
  };
  return {game, raid, advance, impacts, boss, mates};
}

test("raid trip is fixed, distinct from Glast Heim, and absent from ordinary and quick party stages",()=>{
  assert.deepEqual(validatePartyTrip(RAID_TRIP),RAID_TRIP);
  assert.equal(PARTY_STAGES.includes(DARK_LORD_RAID),false);
  for(const diff of [{pace:3},{easy:1},{count:2},{hp:.5},{damage:2},{bossUp:1},{world:1}])
    assert.equal(validatePartyTrip({...RAID_TRIP,diff:{...RAID_TRIP.diff,...diff}}),null);
  assert.equal(validatePartyTrip({stage:"glast_heim",diff:{...RAID_TRIP.diff,pace:3}}).diff.pace,3);
  const stage=darkLordStage();
  stage.bosses.pop();
  assert.deepEqual(darkLordStage().bosses,[{t:0,id:"dark_lord"}]);
  assert.deepEqual(raidSkills("crusader"),["provoke","endure"]);
  assert.deepEqual(raidSkills("crusader",true),["provoke","endure","auto_guard"]);
  assert.deepEqual(raidSkills("knight",true),["provoke","endure"]);
  assert.deepEqual(raidSkills("blacksmith"),["crazy_uproar","enlarge_weight"]);
  assert.deepEqual(raidSkills("monk"),["heal","chain_combo"]);
  assert.deepEqual(raidSkills("priest"),["heal"]);
  assert.deepEqual(raidSkills("alchemist"),["potion_pitcher"]);
  assert.deepEqual(raidSkills("hunter"),[]);
});

test("solo and every one-to-five member roster use the same five-player boss, timer and shield",()=>{
  for (let size=0;size<=5;size++) {
    const members=Array.from({length:size},(_,i)=>({mid:i+1}));
    const stage=size?darkLordStage(members,1):darkLordStage();
    assert.deepEqual(stage.bossStats.dark_lord,{level:56,hp:2_000_000,damage:200,exp:0});
    assert.equal(stage.runLength,300);
    const {raid,game,advance,impacts}=fixture(1,{},members.map(m=>m.mid));
    if (!size)delete game.coop;
    advance(22.2);
    assert.deepEqual(impacts,[440,160,440]);
    assert.equal(raid.state.shield,80_000);
    assert.equal(raid.state.expires-raid.state.time>9.7,true);
    advance(10);
    assert.equal(impacts.at(-1),520);
  }
});

test("large raids start on separate walkable cells in healing range, tank first",()=>{
  const map=new URL("../ro-survivors-frontend-2026-12-02/assets/maps/gl_chyard/",import.meta.url);
  const walk=readFileSync(new URL("walk.bin",map));
  const {collision}=JSON.parse(readFileSync(new URL("map.json",map),"utf8"));
  const all=[1,3,4,7,8].map(mid=>({mid,raidTank:mid===7}));
  assert.deepEqual(darkLordStage(all.slice(0,3),3).start,darkLordStage().start);
  for(const size of [4,5]){
    const members=all.slice(0,size);
    const cells=members.map(m=>darkLordStage(members,m.mid).start);
    assert.equal(new Set(cells.map(String)).size,size);
    assert.deepEqual(cells[3],[149,248]);
    for(const [x,y] of cells){
      assert.equal(walk[y*collision.w+x],1);
      for(const [u,v] of cells)assert.ok(Math.hypot(x-u,y-v)*32<=520);
    }
  }
});

test("five raiders keep all healing threat and the fifth player's aggro during host migration",()=>{
  const ids=[1,2,3,7,9],options={tanks:[9]};
  const host=fixture(1,options,ids),peer=fixture(7,options,ids);
  assert.equal(host.raid.compact,true);
  assert.equal(fixture().raid.compact,false);
  for(const id of ids)peer.raid.supportThreat(100,id);
  host.raid.receive(7,peer.raid.takeReport());
  assert.equal(host.raid.select(),9);
  peer.raid.sync(host.raid.frame());
  peer.game.coop.replica=false;
  assert.equal(peer.raid.threat.size,5);
  assert.equal(peer.raid.threat.get(9),250);
  assert.equal(peer.raid.select(),9);
  peer.mates.get(9).down=true;
  peer.raid.damage(100);
  assert.equal(peer.raid.select(),7);
});

test("stance is per player and scales hits before shields, threat and support exactly once",()=>{
  const host=fixture(1,{job:"mage",tanks:[2]}), peer=fixture(2,{job:"hunter",tanks:[2]});
  assert.equal(host.raid.outgoing(100),100);
  assert.equal(host.raid.taken,1);
  assert.equal(peer.raid.taken,.85);
  assert.equal(peer.raid.outgoing(100),80);
  assert.equal(peer.raid.outgoing(0),0);
  host.raid.state.shield=50;
  peer.raid.damage(peer.raid.outgoing(100));
  assert.equal(host.raid.damage(peer.raid.takeDamage(),2),30);
  assert.equal(host.raid.threat.get(2),400);
  peer.raid.supportThreat(40);
  peer.raid.supportThreat(80,3);
  host.raid.receive(2,peer.raid.takeReport());
  assert.equal(host.raid.threat.get(2),500);
  assert.equal(host.raid.threat.get(3),40);
  assert.equal(host.raid.select(),2);
  assert.equal(fixture(2).raid.tank,false);
});

test("blacksmith shout redirects a pending heavy and brace replaces the temporary bonus",()=>{
  const {raid,game,advance}=fixture(1,{job:"blacksmith",tanks:[1]});
  raid.damage(3000,2);
  advance(6.1);
  assert.equal(raid.state.victim,2);
  raid.shout();
  assert.equal(raid.state.victim,1);
  raid.damage(100);
  assert.equal(raid.threat.get(1),3001+100*3*5);
  game.buffs.set("brace",{skill:"enlarge_weight",until:game.time+2});
  raid.damage(100);
  assert.equal(raid.threat.get(1),3001+100*3*5+100*5*5);
  raid.damage(10000,2);
  advance(2.1);
  assert.equal(raid.multiplier(),3);
  assert.equal(raid.select(),1);
  advance(3);
  assert.equal(raid.multiplier(),1);
  assert.equal(raid.select(),2);
});

test("only the crusader gains block threat against the boss and only monk combo hits gain triple threat",()=>{
  const {raid,boss}=fixture(1,{job:"crusader"});
  raid.block(100,{});
  assert.equal(raid.threat.size,0);
  raid.block(100,boss);
  raid.damage(100,1,"chain_combo");
  assert.equal(raid.threat.get(1),1100);
  const peer=fixture(2,{job:"monk"});
  peer.raid.block(100,peer.boss);
  peer.raid.shout();
  assert.equal(peer.raid.takeReport(),undefined);
  for(const source of ["chain_combo","combo_finish","heal"])peer.raid.damage(100,2,source);
  raid.receive(2,peer.raid.takeReport());
  assert.equal(raid.damage(peer.raid.takeDamage(),2),300);
  assert.equal(raid.threat.get(2),700);
  assert.equal(peer.raid.takeReport(),undefined);
});

test("only the blacksmith can send a shout, with the hit bonus measured before expiration",()=>{
  const host=fixture(1,{job:"monk",tanks:[2]}),smith=fixture(2,{job:"blacksmith",tanks:[2]});
  host.game.standaloneParty={room:{members:[
    {mid:2,look:{job:"merchant",promotion:"blacksmith"}},{mid:3,look:{job:"priest"}},
  ]}};
  host.raid.receive(3,{taunt:"crazy_uproar"});
  host.raid.receive(2,{taunt:"provoke"});
  assert.equal(host.raid.state.until,0);
  host.advance(6.1);
  smith.raid.shout();
  smith.raid.damage(100);
  smith.game.time=5;
  smith.raid.damage(100);
  host.raid.receive(2,smith.raid.takeReport());
  host.raid.damage(smith.raid.takeDamage(),2);
  assert.equal(host.raid.state.victim,2);
  assert.equal(host.raid.threat.get(2),1+(300+100)*5);
  assert.equal(smith.raid.takeReport(),undefined);
});

test("threat uses damage, effective support, Endure and a five-second taunt with down/leave fallback",()=>{
  const {raid,game,advance,mates}=fixture();
  raid.damage(300,2);
  raid.supportThreat(400,3);
  assert.equal(raid.target().mid,2);
  game.buffs.set("reduction",{skill:"endure",until:10});
  raid.damage(101);
  assert.equal(raid.select(),1);
  raid.provoke(3);
  assert.equal(raid.threat.get(3),304);
  raid.damage(700,2);
  advance(4.9);
  assert.equal(raid.select(),3);
  advance(.2);
  assert.equal(raid.select(),2);
  raid.provoke(3);
  mates.get(3).down=true;
  assert.equal(raid.select(),2);
  mates.delete(2);
  assert.equal(raid.select(),1);
  game.player.dead=true;
  assert.equal(raid.target(),null);
});

test("host targets a single tank, then everyone, repeated snapshots never duplicate the hit",()=>{
  const host=fixture(), tank=fixture(2), healer=fixture(3);
  const sync=()=>{for(const peer of [tank,healer])for(let i=0;i<2;i++)peer.raid.sync(host.raid.frame());};
  host.advance(6.2);
  tank.raid.provoke();
  host.raid.receive(2,tank.raid.takeReport());
  sync();
  assert.equal(healer.raid.state.victim,2);
  host.advance(2);sync();
  assert.deepEqual(host.impacts,[]);
  assert.deepEqual(tank.impacts,[440]);
  assert.deepEqual(healer.impacts,[]);
  host.advance(7);sync();
  assert.deepEqual(host.impacts,[160]);
  assert.deepEqual(tank.impacts,[440,160]);
  assert.deepEqual(healer.impacts,[160]);
});

test("shield absorbs mixed damage exactly once, carries overflow and stuns for five seconds",()=>{
  const host=fixture(), peer=fixture(2);
  host.advance(22.2);
  assert.equal(host.raid.state.shield,SHIELD_HP);
  assert.equal(host.raid.damage(100),0);
  peer.raid.sync(host.raid.frame());
  assert.equal(peer.raid.damage(SHIELD_HP),0);
  assert.equal(host.raid.damage(peer.raid.takeDamage(),2),100);
  assert.equal(peer.raid.takeDamage(),0);
  assert.equal(host.raid.state.shield,0);
  assert.equal(host.raid.state.stun,host.raid.state.time+5);
  const prior=host.impacts.length;
  host.advance(4.9);
  assert.ok(host.boss.busyUntil>host.game.time);
  host.advance(.3);
  assert.ok(host.boss.busyUntil<host.game.time);
  assert.equal(host.impacts.length,prior);
});

test("host handoff continues the same shield deadline and triggers one explosion",()=>{
  const host=fixture(), peer=fixture(2);
  host.advance(23);
  host.raid.damage(1000);
  peer.raid.sync(host.raid.frame());
  peer.game.coop.replica=false;
  assert.equal(peer.raid.state.shield,SHIELD_HP-1000);
  peer.advance(8);
  assert.deepEqual(peer.impacts,[]);
  peer.advance(3);
  assert.equal(peer.raid.state.shield,0);
  assert.deepEqual(peer.impacts,[520]);
});
