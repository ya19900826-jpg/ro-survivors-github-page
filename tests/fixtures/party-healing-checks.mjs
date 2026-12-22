import assert from "node:assert/strict";

const close=(actual,expected)=>assert.ok(Math.abs(actual-expected)<1e-6,`${actual} != ${expected}`);

// Run real skill callbacks and actual party packets in three independent game
// clients. Fixture instrumentation exists only in browser-test responses.
export async function runPartyHealingChecks(people,report) {
  const caster=people[2],[first,second]=people;
  const anchor=await caster.page.evaluate(()=>({x:window.__partyTest.world().player.x,y:window.__partyTest.world().player.y}));
  try {
    for(const person of people)await person.page.evaluate(()=>{
      const w=window.__partyTest.world();
      window.__healingFixture={stats:w.stats,hp:w.hp,god:w.god,weapons:w.weapons.slice(),buffs:new Map(w.buffs),x:w.player.x,y:w.player.y,
        healPlayer:w.healPlayer,shareParty:w.shareParty,trickleHeal:w.trickleHeal,flushHeal:w.flushHeal,enemiesInRadius:w.enemiesInRadius,deityLevel:w.runItems.deityLevel};
      const old=window.__healingFixture;
      w.stats={...w.stats,maxHp:1000,regen:0,regen5:0,regenStill:0,regenMoving:0,areaMult:1,potionMult:1,ext:{...w.stats.ext,pitcherRegen:0.01}};
      w.god=true;w.enemiesInRadius=()=>[];w.trickleHeal=()=>{};w.flushHeal=()=>{};
      w.__healingEvents=[];w.__supportSent=[];
      w.healPlayer=function(amount){this.__healingEvents.push(amount);old.healPlayer.call(this,amount);};
      w.shareParty=function(effect){this.__supportSent.push(structuredClone(effect));old.shareParty.call(this,effect);};
    });
    await caster.page.evaluate(()=>{
      const w=window.__partyTest.world(),old=window.__healingFixture;
      for(const id of ['heal','sanctuary','potion_pitcher'])if(!w.weapons.some(weapon=>weapon.id===id))w.addWeapon(id);
      for(const weapon of w.weapons)weapon.timer=99999;
      w.runItems.deityLevel=function(id){return id==='heal'?1:old.deityLevel.call(this,id);};
    });
    async function phase(states) {
      for(const [index,person]of people.entries())await person.page.evaluate(({state,anchor})=>{
        const w=window.__partyTest.world();w.hp=state.hp;w.player.x=anchor.x+(state.dx??0);w.player.y=anchor.y;
        w.__healingEvents=[];w.__supportSent=[];w.buffs.clear();
      },{state:states[index],anchor});
      const expected=await Promise.all(people.map(person=>person.page.evaluate(()=>{const w=window.__partyTest.world();return{mid:w.coop.me,hp:w.hp,x:w.player.x};})));
      for(const person of people)await person.page.waitForFunction(expected=>{
        const w=window.__partyTest.world();return expected.filter(value=>value.mid!==w.coop.me).every(value=>{
          const mate=w.coop.mates.get(value.mid);return mate?.hp===value.hp&&mate.mhp===1000&&Math.abs(mate.avatar.x-value.x)<2;
        });
      },expected);
    }
    const cast=skill=>caster.page.evaluate(id=>{const w=window.__partyTest.world();return w.weapons.find(weapon=>weapon.id===id).fire(w);},skill);
    const heals=person=>person.page.evaluate(()=>({hp:window.__partyTest.world().hp,events:window.__partyTest.world().__healingEvents}));

    await phase([{hp:100},{hp:100},{hp:100}]);assert.equal(await cast('heal'),true);
    for(const person of people)await person.page.waitForFunction(()=>window.__partyTest.world().__healingEvents.length===3);
    const self=await heals(caster),base=self.events[0];
    close(self.events[1],base*0.3);close(self.events[2],base*0.3);close(self.hp,100+base*1.6);
    for(const person of [first,second]){const result=await heals(person);close(result.events[0],base);close(result.events[1],base*0.15);close(result.events[2],base*0.15);close(result.hp,100+base*1.3);}
    report.partyHealRatios={base,selfPulse:0.3,allyPulse:0.15};

    // Both caster and first recipient have a Loyal Aliza. Amounts should be
    // boosted once at the caster, even when that player is already at full HP.
    for(const person of [caster,first])await person.page.evaluate(()=>{
      const t=window.__partyTest;
      for(const bonus of t.petBonuses("aliza",{pets:{aliza:{intimacy:910}}}))bonus.apply(t.world().stats,1);
    });
    await phase([{hp:100},{hp:100,dx:700},{hp:1000}]);assert.equal(await cast('heal'),true,"a healthy caster must heal injured nearby allies without monsters");
    await first.page.waitForFunction(()=>window.__partyTest.world().__healingEvents.length===3);
    const enhanced=await heals(first);
    close(enhanced.events[0],base*1.06);
    close(enhanced.hp,100+base*1.06*1.3);
    assert.equal((await heals(second)).events.length,0);assert.equal((await heals(caster)).hp,1000);
    report.healFullCasterAndRange=true;

    await phase([{hp:100},{hp:100,dx:300},{hp:1000}]);assert.equal(await cast('sanctuary'),true);
    const sanctuaryStart=await Promise.all(people.map(person=>person.page.evaluate(()=>window.__partyTest.world().time)));
    await caster.page.evaluate(x=>{window.__partyTest.world().player.x=x;},anchor.x+400);
    await first.page.waitForFunction(()=>window.__partyTest.world().__healingEvents.length>=2);
    assert.equal((await heals(second)).events.length,0);assert.equal((await heals(caster)).events.length,0);
    const leaving=await heals(first);
    close(leaving.events[0],1000*0.015*0.5*1.06);
    await first.page.evaluate(x=>{window.__partyTest.world().player.x=x;},anchor.x+400);
    await second.page.evaluate(x=>{window.__partyTest.world().player.x=x;},anchor.x);
    await second.page.waitForFunction(()=>window.__partyTest.world().__healingEvents.length>=2);
    close((await heals(second)).events[0],leaving.events[0]);
    assert.equal((await heals(first)).events.length,leaving.events.length);
    const zone=await caster.page.evaluate(()=>window.__partyTest.world().__supportSent.find(effect=>effect.src==='sanctuary'));
    close(zone.area[0],Math.round(anchor.x));close(zone.area[1],Math.round(anchor.y));
    report.sanctuaryFixedZoneAndEntryExit=true;
    // Let the eight-second ground skill finish on every client. Each frame
    // advances the game at most 50 ms, so a slow runner's game clock falls
    // behind the wall clock: wait on each client's own game time instead.
    for(const [index,person] of people.entries())
      await person.page.waitForFunction(start=>window.__partyTest.world().time>=start+8.5,sanctuaryStart[index],{timeout:60000});

    await phase([{hp:900},{hp:900},{hp:100}]);assert.equal(await cast('potion_pitcher'),true);
    const ownPotion=await heals(caster);assert.equal(ownPotion.events.length,1);const amount=ownPotion.events[0];
    close(amount,1000*0.18*1.06);
    await phase([{hp:800},{hp:200},{hp:1000}]);assert.equal(await cast('potion_pitcher'),true);
    await second.page.waitForFunction(()=>window.__partyTest.world().__healingEvents.length===1);
    close((await heals(second)).events[0],amount);assert.equal((await heals(first)).events.length,0);assert.equal((await heals(caster)).events.length,0);
    for(const person of [first,caster])assert.equal(await person.page.evaluate(()=>window.__partyTest.world().buffValue('regen')),0);
    close(await second.page.evaluate(()=>window.__partyTest.world().buffValue('regen')),10*1.06);
    const targeted=await caster.page.evaluate(()=>window.__partyTest.world().__supportSent.find(effect=>effect.src==='potion_pitcher'));
    assert.equal(targeted.heal,undefined);assert.equal(targeted.buffs,undefined);
    await caster.page.evaluate(effect=>window.__partyTest.world().shareParty(effect),targeted);await second.page.waitForTimeout(300);
    assert.equal((await heals(second)).events.length,1);
    report.potionSingleLowestTargetAndRegeneration=true;report.potionReplayOnce=true;
    console.log('Three-client healing passed: full Heal, 30%/15% pulses, fixed Sanctuary, single-target potion and regeneration');
  } finally {
    for(const person of people)await person.page.evaluate(()=>{
      const w=window.__partyTest.world(),old=window.__healingFixture;if(!old)return;
      for(const key of ['stats','hp','god','weapons','buffs','healPlayer','shareParty','trickleHeal','flushHeal','enemiesInRadius'])w[key]=old[key];
      w.player.x=old.x;w.player.y=old.y;w.runItems.deityLevel=old.deityLevel;delete window.__healingFixture;
    });
  }
}
