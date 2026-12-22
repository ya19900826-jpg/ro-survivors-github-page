import test from "node:test";
import assert from "node:assert/strict";
import {supportTeam,hasInjuredPartyMate,partyPotionTarget,applyPartyPotion,consumePartySupport,sharePartyHealPulse,sharePartyHealingZone} from "../ro-survivors-frontend-2026-12-02/standalone-party-healing.js";
import {validateBattleData} from "../ro-survivors-frontend-2026-12-02/standalone-party-protocol.js";

function game() {
  const packets=[],buffs=[];
  const game={standaloneParty:{},player:{x:100,y:100,dead:false},hp:100,maxHp:100,stats:{maxHp:100},
    coop:{me:1,started:true,link:{online:true},mates:new Map()},
    shareParty:effect=>packets.push(effect),healPlayer(amount){this.hp=Math.min(this.stats.maxHp,this.hp+amount);},addBuff:(...args)=>buffs.push(args)};
  const mate=(hp,maxHp,x=100,y=100,down=false)=>({hp,mhp:maxHp,down,avatar:{x,y,player:{}}});
  return {game,packets,buffs,mate};
}

test("a full-health caster notices injured nearby allies, excluding down, distant and disconnected peers",()=>{
  const {game:g,mate}=game();
  g.coop.mates.set(2,mate(50,100,620));assert.equal(hasInjuredPartyMate(g),true);
  assert.equal(hasInjuredPartyMate(g,130),false);
  g.coop.mates.get(2).avatar.x=621;assert.equal(hasInjuredPartyMate(g),false);
  g.coop.mates.set(2,mate(0,100,100,100,true));assert.equal(hasInjuredPartyMate(g),false);
  g.coop.mates.set(2,mate(50,100));g.coop.link.online=false;assert.equal(hasInjuredPartyMate(g),false);
  g.coop.link.online=true;delete g.standaloneParty;assert.equal(hasInjuredPartyMate(g),false);
});

test("ally Heal pulses are 15% of the original cast, independent of party size",()=>{
  const {game:g,packets}=game();sharePartyHealPulse(g,100);
  assert.deepEqual(packets,[{src:'heal',heal:15}]);
  assert.equal(validateBattleData({k:'help',x:100,y:100,h:packets[0]}),true);
  delete g.standaloneParty;sharePartyHealPulse(g,100);assert.equal(packets.length,1);
});

test("Sanctuary shares its fixed ground position and the full per-tick amount",()=>{
  const {game:g,packets}=game();
  g.player.x=999;sharePartyHealingZone(g,'sanctuary',100,200,130,12);
  assert.deepEqual(packets,[{src:'sanctuary',heal:12,area:[100,200,130]}]);
});

test("Potion Pitcher picks exactly one target by HP percentage, preserves self ties and the 80% trigger",()=>{
  const {game:g,mate}=game();g.hp=60;
  g.coop.mates.set(2,mate(70,200));g.coop.mates.set(3,mate(15,100,621));
  assert.equal(partyPotionTarget(g).mid,2,"35% beats the caster's 60%, despite more absolute HP");
  g.coop.mates.get(2).down=true;assert.equal(partyPotionTarget(g).self,true);
  g.coop.mates.set(2,mate(60,100));assert.equal(partyPotionTarget(g).self,true);
  g.hp=100;g.coop.mates.set(2,mate(80,100));assert.equal(partyPotionTarget(g).mid,2);
  g.coop.mates.get(2).hp=81;assert.equal(partyPotionTarget(g),null);
  g.hp=80;delete g.standaloneParty;assert.equal(partyPotionTarget(g).self,true);
  g.hp=81;assert.equal(partyPotionTarget(g),null);
});

test("a targeted potion and its regeneration reach only the chosen slot, once, without legacy area-heal fields",()=>{
  const {game:caster,packets}=game();applyPartyPotion(caster,{mid:3,self:false},25,2);
  assert.equal(packets.length,1);assert.equal(packets[0].heal,undefined);assert.equal(packets[0].buffs,undefined);
  assert.equal(validateBattleData({k:'help',x:100,y:100,h:packets[0]}),true);
  const {game:other}=game();other.coop.me=2;
  const {game:recipient}=game();recipient.coop.me=3;
  assert.equal(consumePartySupport(caster,packets[0]),null);assert.equal(consumePartySupport(other,packets[0]),null);
  assert.deepEqual(consumePartySupport(recipient,packets[0]),{src:'potion_pitcher',heal:25,buffs:[['regen',2,5]]});
  assert.equal(consumePartySupport(recipient,structuredClone(packets[0])),null);
  assert.equal(caster.hp,100,"the sender is not also healed");
});

test("self potions keep the existing healing cap and buff, while regular support is untouched",()=>{
  const {game:g,packets,buffs}=game();g.hp=80;applyPartyPotion(g,{self:true},25,2);
  assert.equal(g.hp,100);assert.equal(packets.length,0);assert.deepEqual(buffs,[['regen',2,5,'potion_pitcher']]);
  const legacy={src:'heal',heal:100};assert.equal(consumePartySupport(g,legacy),legacy);
  for(const amount of [NaN,Infinity,-1,0]){applyPartyPotion(g,{self:false,mid:2},amount);assert.equal(packets.length,0);}
});

test("a party on the shared world boss map shares support without a party battle",()=>{
  const {game:g,packets,mate}=game();delete g.coop;delete g.standaloneParty;
  g.huntTeam={me:4,started:true,link:{online:true},mates:new Map([[0,{...mate(.5,1),name:"友"}]])};
  assert.equal(supportTeam(g),g.huntTeam);
  assert.equal(hasInjuredPartyMate(g),true);
  // HP arrives as a share of 1, which is all the target choice needs. Seat 0 is a real one.
  assert.deepEqual(partyPotionTarget(g),{mid:0,self:false,hp:.5,maxHp:1});
  applyPartyPotion(g,partyPotionTarget(g),25);sharePartyHealPulse(g,100);sharePartyHealingZone(g,"sanctuary",1,2,3,4);
  assert.deepEqual(packets.map(p=>p.src),["potion_pitcher","heal","sanctuary"]);
  const {game:friend}=game();delete friend.coop;delete friend.standaloneParty;friend.huntTeam={me:0};
  assert.equal(consumePartySupport(friend,packets[0]).heal,25);
  g.huntTeam.link.online=false;assert.equal(hasInjuredPartyMate(g),false);
  delete g.huntTeam;sharePartyHealPulse(g,100);assert.equal(packets.length,3,"alone, nothing is sent");
});
