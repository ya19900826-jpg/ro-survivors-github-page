import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import { ANT_NEST_STAGE, MAYA_PET } from "../ro-survivors-frontend-2026-12-02/standalone-ant-hell.js";
import { ALICE_EGG, ALICE_PET, ALIZA_EGG, ALIZA_PET, KNIGHTS_ID, KNIGHTS_STAGE, PRISON_ID, PRISON_STAGE, ZEALOTUS_EGG, ZEALOTUS_PET } from "../ro-survivors-frontend-2026-12-02/standalone-glast-heim.js";
import { XMAS_STAGE, XMAS_GARM_EGG, XMAS_GARM_PET } from "../ro-survivors-frontend-2026-12-02/standalone-xmas.js";

const bundle = readFileSync(new URL(
  "../ro-survivors-frontend-2026-12-02/build/main-B5fPZH1M.js", import.meta.url,
), "utf8");
function extract(start, end) {
  assert.equal(bundle.split(start).length - 1, 1, `unique start: ${start}`);
  const from = bundle.indexOf(start), to = bundle.indexOf(end, from + start.length);
  assert.ok(to > from, `following boundary: ${end}`);
  return bundle.slice(from, to);
}

// Exercise the shipped egg registry, kill-drop branch, settlement and restore
// code. Bonus constructors, surrounding game state, RNG and storage are fixtures.
const implementations = [
  extract("function isStandaloneSnakePet(", "function un("),
  extract("function un(", "const fb="),
  extract("function Ft(", "function N_("),
  extract("const fb=1e3,D5=", "function N5("),
  extract("function z_(", "function yb("),
  extract("function kw(", "function Aa("),
  "function rollEgg(e,l=false,c=1){" + extract(
    "const h=$n[e.def.id],festivalEgg=", "const m=e.def.boss===",
  ) + "}",
  "function restoreEggLocks(e){" + extract(
    "for(const i of this.runEggs)", "const t=this.weapons.find",
  ) + "}",
].join("\n");
const bonuses = Object.fromEntries("eg ar wh sg ag Zf dl Uv Gv Wv tg Hv Kv kL xL SL ML $L SE gL".split(" ")
  .map(name => [name, value => value]));

function fixture({ standalone = true, roll = 0, pets = {}, world = {} } = {}) {
  let state = { pets: structuredClone(pets) }, randomCalls = 0, writes = 0;
  const drops = [];
  const context = {
    ...bonuses, MAYA_PET, ALICE_EGG, ALICE_PET, ALIZA_EGG, ALIZA_PET, ZEALOTUS_EGG, ZEALOTUS_PET, XMAS_GARM_EGG, XMAS_GARM_PET, Fo: [{ id: "another_secret", egg: 9999, secret: true }],
    isStandaloneGame: () => standalone,
    ge: () => { randomCalls++; return roll; }, Gn: 0,
    awardStandaloneShadowDyeForKill: () => false,
    Ln: () => structuredClone(state),
    ww: next => { state = next; writes++; },
    d: (key, args) => key.replace(/\{(\w+)\}/g, (_, k) => args[k]),
    Aa: id => id,
  };
  vm.createContext(context);
  vm.runInContext(implementations, context);
  const game = {
    localStageLoot: true, stageId: "louyang", script: { season: true },
    noEgg: new Set(Object.keys(pets)), runEggs: [],
    dropPickup: (...args) => drops.push(args),
    ...world,
  };
  return {
    context, game, drops, eggMap: vm.runInContext("B5", context),
    kill(id = "dark_snake_lord", { blocked = false, multiplier = 1, boss = "mvp", wbInit = false } = {}) {
      context.rollEgg.call(game, { def: { id, boss }, x: 10, y: 20, wbInit }, blocked, multiplier);
    },
    settle(eggs, active = null, seconds = 0) { context.z_(active, seconds, eggs); },
    restore(eggs, pickups = []) { game.runEggs = eggs; context.restoreEggLocks.call(game, { pickups }); },
    state: () => state, randomCalls: () => randomCalls, writes: () => writes,
  };
}

const practice = { stageId: ANT_NEST_STAGE, script: {} };

const hall = { stageId: KNIGHTS_ID, script: KNIGHTS_STAGE };
test("Aliza requires only Loyal Alice and keeps her without any boss kills", () => {
  const f = fixture({ world: hall });
  assert.equal(f.eggMap[ALIZA_EGG], undefined);
  f.kill("aliza");
  f.kill("dark_illusion");
  assert.deepEqual(f.drops, []);
  f.settle([ALIZA_EGG]);
  assert.equal(f.state().pets.aliza, undefined);
  assert.equal(f.context.G_("aliza", {}), false);
  f.settle([ALICE_EGG]);
  f.settle([], "alice", (909 - 250) * 5);
  assert.equal(f.context.G_("aliza", { dark_illusion: 5, aliza: 5 }), false);
  f.settle([], "alice", 5);
  const before = f.state().pets.alice, writes = f.writes();
  assert.equal(f.context.G_("aliza", {}), true);
  assert.equal(f.state().pets.aliza.intimacy, 250);
  assert.deepEqual(f.state().pets.alice, before);
  assert.equal(f.context.G_("aliza", {}), false);
  assert.equal(f.writes(), writes + 1);
});

test("existing evolutions still count the evolved monster itself", () => {
  const f = fixture({ pets: { poring: { intimacy: 910 } } });
  assert.equal(f.context.G_("mastering", { dark_illusion: 5 }), false);
  assert.equal(f.context.G_("mastering", { mastering: 5 }), true);
});

test("only Alice rolls egg 9027 at a fixed 1% per kill, including Easy and maximum difficulty", () => {
  assert.equal(ALICE_EGG, 9027);
  for (const [easy, multiplier] of [[1, 1], [0, 1], [0, 2.5]]) {
    const world = { ...hall, difficulty: { easy } };
    const hit = fixture({ world, roll: .009999 });
    assert.equal(hit.eggMap[9027], "alice");
    for (const { id } of KNIGHTS_STAGE.bosses) hit.kill(id);
    hit.kill("raydric", { boss: null });
    hit.kill("alice", { boss: null, blocked: true });
    assert.equal(hit.randomCalls(), 0);
    hit.kill("alice", { boss: null, multiplier });
    hit.kill("alice", { boss: null, multiplier });
    assert.deepEqual(hit.drops, [["egg", 24, 24, 0, 9027, 0]]);
    assert.equal(hit.randomCalls(), 1);
    const miss = fixture({ world, roll: .01 });
    miss.kill("alice", { boss: null, multiplier });
    assert.deepEqual(miss.drops, []);
  }
});

test("Alice hatches once at settlement and never drops for an owner or after a checkpoint", () => {
  const f = fixture({ world: hall });
  f.restore([], [{ kind: "egg", ref: 9027 }]);
  f.kill("alice", { boss: null });
  assert.equal(f.randomCalls(), 0);
  assert.deepEqual(f.state().pets, {});
  f.settle([9027]);
  assert.equal(f.state().pets.alice.intimacy, 250);
  const owner = fixture({ world: hall, pets: f.state().pets });
  owner.kill("alice", { boss: null });
  assert.equal(owner.randomCalls(), 0);
  assert.deepEqual(owner.drops, []);
});

test("only the Prison MVP drops the Zealotus egg, at the shared 1% boss rate", () => {
  assert.equal(ZEALOTUS_EGG, 9026);
  const world = { stageId: PRISON_ID, script: PRISON_STAGE };
  for (const multiplier of [1, 2]) {
    const hit = fixture({ world, roll: .01 * multiplier - .000001 });
    assert.equal(hit.eggMap[9026], "zealotus");
    for (const { id } of PRISON_STAGE.bosses) if (id !== "zealotus") hit.kill(id, { multiplier });
    hit.kill("zealotus", { blocked: true });
    assert.equal(hit.randomCalls(), 0);
    hit.kill("zealotus", { multiplier });
    hit.kill("zealotus", { multiplier });
    assert.deepEqual(hit.drops, [["egg", 24, 24, 0, 9026, 0]]);
    assert.equal(hit.randomCalls(), 1);
    hit.settle([9026]);
    assert.equal(hit.state().pets.zealotus.intimacy, 250);
    const miss = fixture({ world, roll: .01 * multiplier });
    miss.kill("zealotus", { multiplier });
    assert.deepEqual(miss.drops, []);
    const owner = fixture({ world, pets: hit.state().pets });
    owner.kill("zealotus", { multiplier });
    assert.equal(owner.randomCalls(), 0);
  }
  assert.equal(fixture({ standalone: false }).eggMap[9026], undefined);
});

test("Maya's pet egg uses the 1% boss rate and the difficulty multiplier in solo practice", () => {
  for (const multiplier of [1, 2]) {
    const hit = fixture({ world: practice, roll: .01 * multiplier - .000001 });
    assert.equal(hit.eggMap[9149], "maya");
    hit.kill("maya", { multiplier });
    hit.kill("maya", { multiplier });
    assert.deepEqual(hit.drops, [["egg", 24, 24, 0, 9149, 0]]);
    assert.equal(hit.randomCalls(), 1);
    assert.equal(hit.writes(), 0);
    const miss = fixture({ world: practice, roll: .01 * multiplier });
    miss.kill("maya", { multiplier });
    assert.deepEqual(miss.drops, []);
  }
});

test("world hunts, other stages, blocked loot and ordinary ant eggs cannot award Maya", () => {
  for (const [world, options] of [
    [{}, { wbInit: true }], [{ difficulty: { world: 1 } }], [{ coop: {} }],
    [{ localStageLoot: false }], [{ stageId: "prontera" }], [{}, { blocked: true }], [{}, { boss: null }],
  ]) {
    const f = fixture({ world: { ...practice, ...world } });
    f.kill("maya", options);
    f.kill("ant_egg", { boss: null });
    assert.equal(f.randomCalls(), 0);
    assert.deepEqual(f.drops, []);
  }
  assert.equal(fixture({ standalone: false }).eggMap[9149], undefined);
});

test("Maya survives resume and settlement without duplicate eggs or lost intimacy", () => {
  for (const [eggs, pickups] of [[[], [{ kind: "egg", ref: 9149 }]], [[9149], []]]) {
    const resumed = fixture({ world: practice });
    resumed.restore(eggs, pickups);
    resumed.kill("maya");
    assert.deepEqual(resumed.drops, []);
    assert.deepEqual(resumed.state().pets, {});
  }
  const hatched = fixture({ world: practice });
  hatched.settle([9149]);
  assert.equal(hatched.state().pets.maya.intimacy, 250);
  hatched.settle([], "maya", 50);
  assert.equal(hatched.state().pets.maya.intimacy, 260);
  const owned = fixture({ world: practice, pets: hatched.state().pets });
  owned.kill("maya");
  assert.equal(owned.randomCalls(), 0);
  owned.settle([9149]);
  assert.deepEqual(owned.state(), hatched.state());
});

test("snake egg resolves only in standalone; ordinary boss and mob rates stay unchanged", () => {
  const local = fixture(), online = fixture({ standalone: false });
  assert.equal(local.eggMap[9148], "dark_snake_lord");
  assert.equal(online.eggMap[9148], undefined);
  assert.equal(local.eggMap[9001], "poring");
  assert.equal(online.eggMap[9001], "poring");
  assert.equal(local.eggMap[9069], undefined);
  assert.equal(local.eggMap[9999], undefined);
  assert.equal(local.context.un(true), .01);
  assert.equal(local.context.un(false), .001);
});

test("Evil Snake Lord drops its own pet egg below the 1% boundary, never automatically grants it", () => {
  const below = fixture({ roll: .009999 });
  below.kill();
  assert.deepEqual(below.drops, [["egg", 24, 24, 0, 9148, 0]]);
  assert.deepEqual(below.state(), { pets: {} });
  assert.equal(below.writes(), 0);
  for (const roll of [.01, .5, .999999]) {
    const missed = fixture({ roll }); missed.kill();
    assert.deepEqual(missed.drops, []);
    assert.equal(missed.randomCalls(), 1);
  }
});

test("the existing difficulty loot multiplier applies to the base egg chance", () => {
  const below = fixture({ roll: .019999 }); below.kill(undefined, { multiplier: 2 });
  assert.equal(below.drops.length, 1);
  const boundary = fixture({ roll: .02 }); boundary.kill(undefined, { multiplier: 2 });
  assert.equal(boundary.drops.length, 0);
});

test("the secret-pet exception requires the local Lantern Festival stage", () => {
  for (const options of [
    { standalone: false },
    { world: { localStageLoot: false } },
    { world: { stageId: "prontera" } },
  ]) {
    const f = fixture(options); f.kill();
    assert.deepEqual(f.drops, []);
    assert.equal(f.randomCalls(), 0);
  }
  const blocked = fixture(); blocked.kill(undefined, { blocked: true });
  assert.deepEqual(blocked.drops, []);
  assert.equal(blocked.randomCalls(), 0);
});

test("other secret/evolution pets and seasonal pet exclusions stay intact", () => {
  for (const id of ["another_secret", "mastering", "moonlight", "poring"]) {
    const f = fixture(); f.kill(id);
    assert.deepEqual(f.drops, []);
  }
  const regular = fixture({ world: { stageId: "prontera", script: {} } });
  regular.kill("poring", { boss: null });
  assert.equal(regular.drops[0][4], 9001);
});

test("only one egg may drop per run, and an already-owned snake pet never drops again", () => {
  const f = fixture(); f.kill(); f.kill();
  assert.equal(f.drops.length, 1);
  assert.equal(f.randomCalls(), 1);
  const owned = fixture({ pets: { dark_snake_lord: { intimacy: 910, at: 1 } } });
  owned.kill();
  assert.deepEqual(owned.drops, []);
  assert.equal(owned.randomCalls(), 0);
});

test("settling a collected egg hatches the snake pet and preserves other pets", () => {
  const f = fixture({ pets: { poring: { intimacy: 800, name: "Existing" } } });
  f.settle([9148]);
  assert.equal(f.state().pets.dark_snake_lord.intimacy, 250);
  assert.equal(typeof f.state().pets.dark_snake_lord.at, "number");
  assert.deepEqual(f.state().pets.poring, { intimacy: 800, name: "Existing" });
  assert.equal(f.writes(), 1);
  const connected = fixture({ standalone: false }); connected.settle([9148]);
  assert.equal(connected.state().pets.dark_snake_lord, undefined);
});

test("duplicate eggs never reset an existing snake pet's intimacy or name", () => {
  const pet = { intimacy: 910, at: 1, name: "My snake" };
  const f = fixture({ pets: { dark_snake_lord: pet } });
  f.settle([9148, 9148], "dark_snake_lord");
  assert.deepEqual(f.state().pets.dark_snake_lord, pet);
});

test("restoring a collected snake egg restores the per-run duplicate-drop lock", () => {
  const f = fixture(); f.restore([9148]);
  assert.equal(f.game.noEgg.has("dark_snake_lord"), true);
  f.kill();
  assert.deepEqual(f.drops, []);
  assert.equal(f.randomCalls(), 0);
});

test("an uncollected snake egg also keeps its drop lock after resuming", () => {
  const f = fixture();f.restore([], [{ kind: "egg", ref: 9148 }]);
  f.kill();
  assert.deepEqual(f.drops, []);
  assert.equal(f.randomCalls(), 0);
  assert.deepEqual(f.state(), { pets: {} });
});

const snowFestival = { stageId: XMAS_STAGE, script: { season: true } };

test("Garm drops the Garm Baby egg at the 1% boss rate times the loot multiplier in the Snow Festival", () => {
  for (const multiplier of [1, 2]) {
    const hit = fixture({ world: snowFestival, roll: .01 * multiplier - .000001 });
    assert.equal(hit.eggMap[XMAS_GARM_EGG], "garm");
    hit.kill("garm", { multiplier });
    hit.kill("garm", { multiplier });
    assert.deepEqual(hit.drops, [["egg", 24, 24, 0, XMAS_GARM_EGG, 0]]);
    assert.equal(hit.randomCalls(), 1);
    const miss = fixture({ world: snowFestival, roll: .01 * multiplier });
    miss.kill("garm", { multiplier });
    assert.deepEqual(miss.drops, []);
  }
});

test("only Garm in the local Snow Festival can drop the Garm Baby egg", () => {
  for (const [world, id, options] of [
    [snowFestival, "garm_baby", { boss: null }], [snowFestival, "garm_pup", { boss: null }],
    [snowFestival, "knight_of_windstorm"], [{ stageId: "louyang", script: { season: true } }, "garm"],
    [{ stageId: "prontera", script: {} }, "garm"], [{ ...snowFestival, localStageLoot: false }, "garm"],
    [snowFestival, "garm", { blocked: true }],
  ]) {
    const f = fixture({ world });
    f.kill(id, options);
    assert.equal(f.randomCalls(), 0, `${world.stageId}/${id}`);
    assert.deepEqual(f.drops, []);
  }
  // Evil Snake Lord's egg stays in the Lantern Festival.
  const snake = fixture({ world: snowFestival }); snake.kill("dark_snake_lord");
  assert.deepEqual(snake.drops, []);
  assert.equal(fixture({ standalone: false }).eggMap[XMAS_GARM_EGG], undefined);
  assert.equal(XMAS_GARM_PET.petName, "Garm Baby");
});

test("a Garm Baby egg hatches once and an owned Garm Baby never drops another", () => {
  const f = fixture({ world: snowFestival });
  f.settle([XMAS_GARM_EGG]);
  assert.equal(f.state().pets.garm.intimacy, 250);
  const owned = fixture({ world: snowFestival, pets: f.state().pets });
  owned.kill("garm");
  assert.equal(owned.randomCalls(), 0);
  owned.settle([XMAS_GARM_EGG]);
  assert.deepEqual(JSON.parse(JSON.stringify(owned.state())), JSON.parse(JSON.stringify(f.state())));
  const resumed = fixture({ world: snowFestival });
  resumed.restore([XMAS_GARM_EGG], []);
  resumed.kill("garm");
  assert.deepEqual(resumed.drops, []);
});
