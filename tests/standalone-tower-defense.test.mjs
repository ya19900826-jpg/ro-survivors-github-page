import assert from "node:assert/strict";
import {test} from "node:test";
import * as rules from "../ro-survivors-frontend-2026-12-02/standalone-tower-defense-rules.js";
import {readRecord,writeRecord} from "../ro-survivors-frontend-2026-12-02/standalone-tower-defense.js";

const {COLS,DEFENSE_MAP,DEFENSE_WAVES,DefenseBattle,ENEMIES,LIVES,MERCENARIES,ROLES,ROUTES,ROWS,SKILLS,SQUAD_LIMIT} = rules;
const hired = MERCENARIES.map(({id,job}) => rules.operatorFrom({id,name:id,job}));
const merc = id => hired.find(op => op.id === id);
// A sensible defense: hold where both roads meet, shooters and healer behind.
const PLAN = [["merc_swordsman",7,3,2],["merc_archer",6,2,3],["merc_hunter",8,4,2],["merc_crusader",8,3,2],
  ["merc_priest",9,2,2],["merc_wizard",6,4,1],["merc_knight",9,3,2],["merc_assassin",10,3,2]];
function play(squad, {seed=1,plan=PLAN}={}) {
  const battle = new DefenseBattle(squad,{seed});
  while (battle.state === "playing" && battle.time < 600) {
    battle.advance(.2);
    battle.drain();
    for (const [id,x,y,facing] of plan) {
      const card = battle.card(id);
      if (!card || card.unit || battle.blocked(id) === "cooldown") continue;
      battle.deploy(id,x,y,facing);
      break;
    }
    for (const unit of battle.units) if (battle.targets(unit).length || unit.op.role === "medic" && unit.hp < unit.maxHp) battle.useSkill(unit.op.id);
  }
  return battle;
}
const still = squad => { const battle = new DefenseBattle(squad,{waves:[{t:9999,kind:"goblin",route:"north",count:1,gap:1}]}); battle.points = 99; return battle; };

test("both roads run on road tiles from a gate to the camp", () => {
  assert.ok(DEFENSE_MAP.every(row => row.length === COLS));
  assert.equal(DEFENSE_MAP.length,ROWS);
  for (const name of ["north","south"]) {
    const route = ROUTES[name];
    assert.equal(rules.tileAt(...route[0]),"S");
    assert.equal(rules.tileAt(...route.at(-1)),"C");
    assert.ok(route.slice(1,-1).every(([x,y]) => rules.tileAt(x,y) === "="),name);
    assert.ok(route.slice(1).every(([x,y],i) => Math.abs(x-route[i][0])+Math.abs(y-route[i][1]) === 1));
  }
  for (const wave of DEFENSE_WAVES) assert.ok(ENEMIES[wave.kind] && ROUTES[wave.route]);
  assert.ok(DEFENSE_WAVES.every(wave => !!ENEMIES[wave.kind].air === wave.route.endsWith("Air")));
});

test("every playable job has a role and a skill", () => {
  for (const job of ["swordsman","mage","archer","acolyte","thief","merchant","taekwon","ninja","gunslinger","knight","crusader","wizard","sage","hunter",
    "bard","priest","monk","assassin","rogue","blacksmith","alchemist","star_gladiator","soul_linker"]) {
    assert.ok(ROLES[rules.jobRole(job)],job);
    assert.ok(SKILLS[rules.jobSkill(job)],job);
  }
});

test("a character's own numbers matter, within limits", () => {
  const make = stats => rules.operatorFrom({id:"a",name:"a",job:"knight",stats});
  const base = {maxHp:720,powerMelee:11.6,skillMelee:1,damageMult:1,def:10,armor:0,damageReduction:0,flee:0,haste:.2,critChance:.05,critMult:1.6,speedMult:1};
  const plain = make(base), better = (change,key,sign=1) => assert.ok((make({...base,...change})[key]-plain[key])*sign > 0,`${key} ${JSON.stringify(change)}`);
  better({powerMelee:30},"atk"); better({maxHp:2000},"maxHp"); better({haste:.8},"interval",-1); better({def:80},"guard");
  better({flee:.3},"flee"); better({critChance:.4},"crit"); better({pierceChance:.5},"pierce"); better({speedMult:1.4},"redeploy",-1); better({castHaste:.5},"spRate");
  // Magic power does nothing for a sword.
  assert.equal(make({...base,powerMagic:99}).atk,plain.atk);
  const huge = make({...base,powerMelee:1e9,maxHp:1e9,def:1e9,flee:9,haste:99});
  assert.ok(huge.atk/ROLES.guard.atk <= 2.2 && huge.maxHp/ROLES.guard.hp <= 2 && huge.guard < .8 && huge.flee <= .5);
  // Gear never changes the role itself.
  assert.deepEqual([huge.cost,huge.block,huge.high],[plain.cost,plain.block,plain.high]);
  for (const value of Object.values(rules.operatorFrom({id:"b",name:"b",job:"wizard",stats:{}}))) if (typeof value === "number") assert.ok(Number.isFinite(value));
});

test("own characters are picked first and mercenaries fill the missing roles", () => {
  const own = rules.operatorFrom({id:"hero:1",name:"Hero",job:"knight",stats:{maxHp:900,powerMelee:12}});
  const squad = rules.suggestSquad([own,...hired]);
  assert.equal(squad[0],"hero:1");
  assert.equal(squad.length,SQUAD_LIMIT);
  assert.equal(new Set(squad).size,SQUAD_LIMIT);
  const roles = new Set(squad.map(id => id === "hero:1" ? "guard" : merc(id).role));
  for (const role of ["vanguard","sniper","medic","defender","caster","guard"]) assert.ok(roles.has(role),role);
  const many = Array.from({length:12},(_,i) => rules.operatorFrom({id:`hero:${i}`,name:"",job:"archer",stats:{maxHp:200,powerRanged:i}}));
  assert.ok(rules.suggestSquad([...many,...hired]).every(id => id.startsWith("hero:")));
});

test("deployment follows terrain, cost, limit and cooldown", () => {
  const battle = still(hired);
  battle.points = 5;
  assert.equal(battle.blocked("merc_knight"),"points");
  battle.points = 99;
  assert.ok(!battle.canPlace("merc_knight",6,2) && battle.canPlace("merc_knight",6,3));
  assert.ok(!battle.canPlace("merc_archer",6,3) && battle.canPlace("merc_archer",6,2));
  assert.ok(!battle.canPlace("merc_knight",0,1) && !battle.canPlace("merc_knight",11,3),"gates stay free");
  const unit = battle.deploy("merc_knight",6,3,2);
  assert.equal(battle.points,99-ROLES.guard.cost);
  assert.equal(battle.deploy("merc_crusader",6,3,2),null,"one ally per tile");
  assert.ok(unit.cells.has("5,3") && !unit.cells.has("7,3"),"the range follows the facing");
  assert.ok(battle.retreat("merc_knight"));
  assert.equal(battle.points,99-ROLES.guard.cost+ROLES.guard.cost/2);
  assert.equal(battle.blocked("merc_knight"),"cooldown");
  battle.advance(merc("merc_knight").redeploy+1);
  assert.equal(battle.blocked("merc_knight"),null);
  assert.equal(battle.cost(battle.card("merc_knight")),ROLES.guard.cost*1.5);
});

test("fighters block no more than their limit and cannot reach flyers", () => {
  const battle = still(hired), unit = battle.deploy("merc_knight",3,1,2);
  unit.op = {...unit.op,atk:1};
  for (let i = 0; i < 4; i++) battle.spawn({kind:"goblin",route:"north"});
  const flyer = battle.spawn({kind:"condor",route:"northAir"});
  battle.advance(5);
  assert.equal(unit.blocking.length,2);
  assert.equal(flyer.hp,flyer.maxHp);
  assert.equal(battle.enemies.filter(enemy => !enemy.blocker && !enemy.def.air && enemy.x > 3.6).length,2,"the rest walk past");
  battle.retreat("merc_knight");
  assert.ok(battle.enemies.every(enemy => !enemy.blocker));
});

test("skills need full SP and strikes need a target", () => {
  const battle = still([rules.operatorFrom({id:"m",name:"m",job:"monk"})]), unit = battle.deploy("m",3,1,2);
  assert.ok(!battle.useSkill("m"));
  unit.sp = unit.spMax;
  assert.ok(!battle.useSkill("m"),"nothing in range");
  assert.equal(unit.sp,unit.spMax);
  const enemy = battle.spawn({kind:"leader",route:"north"});
  Object.assign(enemy,{x:2,y:1,leg:2});
  assert.ok(battle.useSkill("m"));
  assert.ok(enemy.hp < enemy.maxHp);
  assert.equal(unit.sp,0);
});

test("leaks cost lives and end the battle; stars follow the lives left", () => {
  const battle = new DefenseBattle(hired);
  battle.advance(200);
  assert.equal(battle.state,"lost");
  assert.equal(battle.stars,0);
  assert.equal(battle.lives,0);
  assert.deepEqual([LIVES,LIVES-1,5,4,1,0].map(rules.starsFor),[3,2,2,1,1,0]);
});

test("the frame rate does not change a battle", () => {
  const run = step => { const battle = new DefenseBattle(hired,{seed:5}); battle.points = 99; for (const [id,x,y,f] of PLAN.slice(0,5)) battle.deploy(id,x,y,f);
    for (let i = 0; i < Math.round(60/step); i++) battle.advance(step); return battle; };
  const a = run(.05), b = run(.1);
  assert.ok(Math.abs(a.time-b.time) < .05);
  assert.deepEqual([a.kills,a.lives,a.leaked],[b.kills,b.lives,b.leaked]);
});

test("mercenaries alone can clear the stage and strong characters earn three stars", () => {
  const stronger = (atk,hp) => hired.map(op => ({...op,atk:op.atk*atk,maxHp:Math.round(op.maxHp*hp)}));
  for (const seed of [1,2,3]) {
    const plain = play(hired,{seed}), weak = play(stronger(.6,.7),{seed}), strong = play(stronger(1.8,1.6),{seed});
    assert.equal(plain.state,"won",`seed ${seed}`);
    assert.equal(weak.state,"lost",`seed ${seed}`);
    assert.equal(strong.stars,3,`seed ${seed}`);
    assert.ok(plain.time > 270 && plain.time < 360,"about five minutes");
    assert.equal(strong.kills,strong.total);
  }
});

test("the record keeps the best result and survives broken storage", () => {
  const data = new Map(), storage = {getItem:key => data.get(key) ?? null,setItem:(key,value) => data.set(key,value)};
  assert.deepEqual(readRecord(storage,"k"),{stars:0,lives:0,squad:[]});
  writeRecord(storage,"k",{stars:2,lives:6});
  writeRecord(storage,"k",{stars:1,lives:3,squad:["a"]});
  assert.deepEqual(readRecord(storage,"k"),{stars:2,lives:6,squad:["a"]});
  data.set("k","{broken");
  assert.equal(readRecord(storage,"k").stars,0);
  data.set("k",JSON.stringify({stars:99,squad:[4,"b"]}));
  assert.deepEqual(readRecord(storage,"k"),{stars:0,lives:0,squad:["b"]});
  assert.doesNotThrow(() => writeRecord({getItem(){throw Error("denied");},setItem(){throw Error("denied");}},"k",{stars:1}));
});
