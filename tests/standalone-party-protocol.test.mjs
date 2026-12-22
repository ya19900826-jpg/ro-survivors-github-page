import test from "node:test";
import assert from "node:assert/strict";
import {validatePartyProfile,validatePartyTrip,validateBattleData,PARTY_DEFAULT_TRIP,PARTY_STAGES,PARTY_PACES} from "../ro-survivors-frontend-2026-12-02/standalone-party-protocol.js";

test("prototype accepts archived jobs and normal Prontera while rejecting malformed profile primitives",()=>{
  for(const job of ["novice","swordsman","mage","acolyte","knight","soul_linker"])assert.ok(validatePartyProfile({name:"測試",look:{job,gender:"m",equip:{}}}));
  for(const job of ["unknown_job","../../evil",{},null,7])assert.equal(validatePartyProfile({name:"測試",look:{job,gender:"m"}}),null);
  assert.equal(validatePartyProfile({name:"測試",look:{job:"mage",gender:"m",promotion:{toString:null}}}),null);
  assert.equal(validatePartyProfile({name:"<img src=x>",look:{job:"mage",gender:"m"}}),null);
  assert.ok(validatePartyTrip(PARTY_DEFAULT_TRIP));
  assert.equal(validatePartyTrip({...PARTY_DEFAULT_TRIP,stage:"endless"}),null);
  assert.equal(validatePartyTrip({...PARTY_DEFAULT_TRIP,diff:{...PARTY_DEFAULT_TRIP.diff,count:100}}),null);
});

test("party expeditions enforce party difficulty ceilings and tier 3+ challenge rules",()=>{
  for(const stage of PARTY_STAGES)assert.equal(validatePartyTrip({stage,diff:PARTY_DEFAULT_TRIP.diff})?.stage,stage);
  assert.ok(PARTY_STAGES.includes("pyramid"));
  assert.ok(PARTY_STAGES.includes("orc_village"));
  assert.ok(PARTY_STAGES.includes("labyrinth"));
  for(const stage of ["sunken_story","glast_heim_story","endless","__proto__",7])assert.equal(validatePartyTrip({...PARTY_DEFAULT_TRIP,stage}),null);
  const hard={count:3,damage:1.5,hp:2,speed:1.5,events:2,bank:1,pick:1.5,pace:3,bossUp:1,totem:1,extra:"ignored"};
  assert.deepEqual(validatePartyTrip({stage:"goblin_throne",diff:hard}),{stage:"goblin_throne",diff:{count:3,damage:1.5,hp:2,speed:1.5,events:2,bank:1,bossUp:1,totem:1,pick:1.5,pace:3}});
  // Challenge checks belong to tier 3+ stages and never apply in easy mode.
  assert.deepEqual(Object.keys(validatePartyTrip({stage:"sewer",diff:hard}).diff).filter(key=>["bossUp","totem"].includes(key)),[]);
  assert.equal(validatePartyTrip({stage:"geffen",diff:{...hard,easy:1}}).diff.bossUp,undefined);
  for(const stage of ["pyramid","orc_village","labyrinth","glast_heim","geffen_dungeon","gl_knt01","gl_prison1"]){
    const diff={...PARTY_DEFAULT_TRIP.diff,bossUp:1,totem:1,revenge:1,caster:1,pace:3};
    assert.deepEqual(validatePartyTrip({stage,diff}),{stage,diff});
    assert.deepEqual(validatePartyTrip({stage,diff:{...diff,easy:1}}).diff,{...PARTY_DEFAULT_TRIP.diff,pace:3,easy:1});
  }
  for(const patch of [{count:3.5},{damage:1.75},{hp:0.5},{speed:"1"},{events:NaN},{bossUp:2},{easy:true}])
    assert.equal(validatePartyTrip({stage:"geffen",diff:{...PARTY_DEFAULT_TRIP.diff,...patch}}),null);
  assert.equal(validatePartyTrip({stage:"sewer",diff:{...PARTY_DEFAULT_TRIP.diff,count:1.2000000000000002}}).diff.count,1.2);
});

test("the party keeps the leader's battle speed on every stage, including tier 3",()=>{
  const {pace,...withoutPace}=PARTY_DEFAULT_TRIP.diff;
  assert.deepEqual(PARTY_PACES,[1,2,3]);
  for(const stage of PARTY_STAGES){
    assert.equal(validatePartyTrip({stage,diff:withoutPace}).diff.pace,1,stage);
    for(const speed of PARTY_PACES)assert.equal(validatePartyTrip({stage,diff:{...withoutPace,pace:speed}}).diff.pace,speed,stage);
    for(const bad of [0,4,1.5,"2",null,NaN])assert.equal(validatePartyTrip({stage,diff:{...withoutPace,pace:bad}}),null,stage);
  }
});

test("player updates accept zero to four Stem Worm cards and older packets",()=>{
  const me={k:"me",x:10,y:20,f:0,hp:1,mhp:1};
  assert.ok(validateBattleData(me));
  for(const sw of [0,10,20,30,40])assert.ok(validateBattleData({...me,sw}));
  for(const sw of [-10,5,10.5,50,"40",null,NaN,Infinity])assert.equal(validateBattleData({...me,sw}),false);
});

test("battle envelopes reject nested malformed tuples and unsafe numeric values",()=>{
  const sample={k:"mobs",n:[],u:[],d:[],g:[],pn:[],pg:[],e:[1,0,5,0,0,0,0]};
  assert.equal(validateBattleData(sample),true);
  assert.equal(validateBattleData({...sample,n:[[1,"wolf",0,100,0,0,100,3]],ps:[[1,77,80,0,0,0,0,0]]}),true);
  for(const ps of [[[1,77,80,0,0,0,0]],[[1,77,80,0,0,2,0,0]],[[1,77,NaN,0,0,0,0,0]],[[1,77,80,0,0,1,-1,0]]])assert.equal(validateBattleData({...sample,ps}),false);
  for(const patch of [{n:[1]},{u:[null]},{d:[{}]},{pn:[{}]},{pg:[[]]},{e:[Infinity]}])assert.equal(validateBattleData({...sample,...patch}),false);
  assert.equal(validateBattleData({k:"me",x:Infinity,y:0,f:0,hp:1,mhp:1}),false);
  assert.equal(validateBattleData({k:"hits",h:[[1,NaN]]}),false);
  assert.equal(validateBattleData(JSON.parse('{"k":"help","x":1,"y":1,"h":{"src":"blessing","__proto__":{}}}')),false);
});
