import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import {
  PRISON_ID, PRISON_NAME, PRISON_HINT, PRISON_STAGE as stage, PRISON_MONSTERS as monsters,
  KNIGHTS_GEAR, PRISON_GEAR as gear, PRISON_TRAITS as traits, linkPrisonDrops,
  PRISON_STUN, PRISON_SLEEP, registerPrisonCards, applyKnightsCardStats, prisonCardDamage, prisonCardHit, prisonCardCounter,
  KNIGHTS_STAGE, KNIGHTS_MONSTERS, knightsText, WHIP, whipSwing, CHAINS, chainAngles, darkWaveAngles,
} from "../ro-survivors-frontend-2026-12-02/standalone-glast-heim.js";
import { usesSweptMovement } from "../ro-survivors-frontend-2026-12-02/standalone-pyramid.js";
import { PARTY_STAGES } from "../ro-survivors-frontend-2026-12-02/standalone-party-protocol.js";

const assets = new URL("../ro-survivors-frontend-2026-12-02/assets/", import.meta.url);
const read = name => readFileSync(new URL(name, assets));
const json = name => JSON.parse(read(name));
const manifest = json("manifest.json");
const folder = "maps/gl_prison1/";
const map = json(manifest.maps[stage.map]);
const provenance = json(folder + "import-provenance.json");

test("the Underprison loads its cell block, preview, sounds and complete directional animations", () => {
  assert.equal(map.source, "gl_prison1");
  assert.equal(map.name, stage.map);
  assert.ok(read("stages/" + PRISON_ID + ".jpg").length);
  assert.equal(manifest.bgm[stage.bgm], provenance.bgm.source);
  for (const { file, sha256 } of [...provenance.outputs, ...provenance.sharedOutputs]) {
    assert.equal(createHash("sha256").update(read(file)).digest("hex"), sha256, file);
  }
  for (const { id, sprite = id } of monsters) {
    const { actions, frames } = json(manifest.sprites[sprite]);
    for (const key of ["idle", "walk", "attack", "hurt", "die"]) {
      const action = actions[key];
      assert.equal(action.dirs.length, 8, id);
      for (const dir of action.dirs) assert.ok(dir.length && dir.every(i => frames[i]), id);
      for (const sound of Object.values(action.sounds)) assert.ok(read(manifest.sounds[sound]).length, id);
    }
  }
});

test("native residents come from the client; Hunter Fly and Cramp borrow sheets under their own IDs", () => {
  const imported = new Map(provenance.monsters.map(m => [m.id, m.source]));
  for (const id of ["skel_prisoner", "zombie_prisoner", "injustice", "rybio", "phendark"]) {
    assert.equal(imported.get(id), "data/sprite/몬스터/" + id);
  }
  assert.equal(imported.get("zealotus"), "data/sprite/몬스터/zherlthsh");
  const borrowed = Object.fromEntries(monsters.filter(m => m.sprite).map(m => [m.id, m.sprite]));
  assert.deepEqual(borrowed, {
    prison_cramp: "cramp", prison_hunter_fly: "hunter_fly", rybio_boss: "rybio", injustice_boss: "injustice",
  });
  const drops = { cramp: 4068, hunter_fly: 4115, rybio: 4194, injustice: 4268 };
  linkPrisonDrops(drops);
  assert.deepEqual(drops, { cramp: 4068, hunter_fly: 4115, rybio: 4194, injustice: 4268,
    prison_cramp: 4068, prison_hunter_fly: 4115, rybio_boss: 4194, injustice_boss: 4268 });
});

test("the yard joins the entrance to the MVP spot, and nothing outside the cell block is walkable", () => {
  const { w, h, file } = map.collision;
  const mask = read(folder + file);
  assert.equal(mask.length, w * h);
  assert.deepEqual(stage.start, map.start);
  assert.ok(usesSweptMovement({ script: stage }));
  const cell = ([x, y]) => y * w + x;
  const visited = new Set([cell(stage.start)]);
  for (const i of visited) {
    assert.equal(mask[i], 1);
    assert.ok(i % w > 0 && i % w < w - 1);
    for (const n of [i - w, i + w, i - 1, i + 1]) if (mask[n]) visited.add(n);
  }
  assert.equal(visited.size, mask.reduce((n, bit) => n + bit, 0));
  assert.ok(visited.has(cell(stage.mvpAt)));
  assert.ok(stage.start[1] - stage.mvpAt[1] >= 40, "the MVP appears across the yard from the entrance");
  // Battles keep everyone 7 ground tiles (14 cells) inside the map edge.
  for (const i of visited) {
    const x = i % w, y = Math.floor(i / w);
    assert.ok(x >= 14 && x < w - 14 && y >= 14 && y < h - 14, `cell ${x},${y} is inside the camera margin`);
  }
});

test("one step above the Chivalry hall, with local levels, traits, names and gear for every encounter", () => {
  assert.equal(knightsText("zh-TW", PRISON_NAME), "古城監獄 2 樓");
  assert.ok(knightsText("en", PRISON_HINT));
  assert.ok(PARTY_STAGES.includes(PRISON_ID));
  assert.ok(Math.abs(stage.mobCurve.mult / KNIGHTS_STAGE.mobCurve.mult - 1.12) < 1e-9);
  assert.ok(Math.abs(stage.mobCurve.hpMult / KNIGHTS_STAGE.mobCurve.hpMult - 1.10) < 1e-9);
  assert.ok(stage.mobExp > KNIGHTS_STAGE.mobExp);
  const hallBosses = KNIGHTS_MONSTERS.filter(m => m.boss);
  monsters.filter(m => m.boss).forEach((boss, index) => assert.ok(boss.hp > hallBosses[index].hp, boss.id));
  assert.deepEqual(stage.bosses, [
    { t: 180, id: "rybio_boss" }, { t: 360, id: "injustice_boss" }, { t: 540, id: "zealotus" },
  ]);
  assert.deepEqual(stage.bosses.map(b => b.id), monsters.filter(m => m.boss).map(m => m.id));
  assert.equal(monsters.find(m => m.id === "zealotus").boss, "mvp");
  assert.equal(stage.bosses.at(-1).t + stage.mvpTime, stage.runLength);
  const ids = new Set(stage.waves.flatMap(w => w.pool));
  assert.deepEqual(ids, new Set(monsters.filter(m => !m.boss).map(m => m.id)));
  let end = 0;
  for (const w of stage.waves) {
    assert.equal(w.from, end);
    assert.ok(w.to > w.from && w.pool.length && w.maxAlive > 0 && w.perSecond > 0);
    end = w.to;
  }
  assert.equal(end, stage.runLength);
  // zh-TW names follow the Taiwan client's card names (idnum2itemdisplaynametable.txt).
  assert.deepEqual(Object.fromEntries(monsters.filter(m => !m.sprite).map(m => [m.id, knightsText("zh-TW", m.name)])), {
    skel_prisoner: "邪骸戰俘", zombie_prisoner: "腐屍戰俘", injustice: "邪惡使者",
    rybio: "瑞比歐", phendark: "阿修羅狂戰士", zealotus: "艾斯恩魔女",
  });
  const hallIds = new Set(KNIGHTS_MONSTERS.map(m => m.id));
  for (const { id, name, level } of monsters) {
    assert.ok(!hallIds.has(id), id);
    assert.ok(level >= 72 && level <= 76, id);
    for (const lang of ["en", "zh-TW", "pt-BR", "ja"]) assert.ok(knightsText(lang, name), `${lang} ${name}`);
    assert.equal(traits[id].length, 3, id);
    assert.ok(gear[id].length && gear[id].every(({ id, rate }) => manifest.items[id] && rate > 0), id);
  }
});

test("Zealotus's whip crosses the 45 degrees ahead in either direction", () => {
  assert.equal(WHIP.damage, 15);
  assert.equal(CHAINS.damage, 10);
  for (const [roll, turn] of [[.2, -1], [.8, 1]]) {
    const swing = whipSwing(1, () => roll);
    assert.equal(swing.turn, turn);
    assert.equal(swing.at(.5), 1);
    assert.ok(Math.abs((swing.at(1) - swing.at(0)) * turn - Math.PI / 4) < 1e-9);
  }
});

test("random chains surround Zealotus and always leave gaps; the second dark fan fills the first one's", () => {
  for (const roll of [() => 0, () => .999, Math.random]) {
    const angles = chainAngles(roll).map(a => a % (Math.PI * 2)).sort((a, b) => a - b);
    assert.equal(angles.length, CHAINS.count);
    angles.forEach((angle, i) => {
      const gap = (angles[(i + 1) % angles.length] - angle + Math.PI * 2) % (Math.PI * 2);
      assert.ok(gap > .3 && gap < 1.3, `gap ${gap}`);
    });
  }
  const [first, second] = darkWaveAngles(0);
  for (const angle of second) assert.ok(Math.min(...first.map(a => Math.abs(a - angle))) > .25);
});

test("the six Underprison cards use their client IDs, slots and agreed effects", () => {
  const cards = {};
  registerPrisonCards((id, monster, slot, bonuses) => { cards[id] = [monster, slot, ...bonuses]; }, {
    luk: amount => ["luk", amount], extra: (key, describe) => amount => [key, amount, describe(amount)],
    text: (...languages) => languages,
  });
  const effects = Object.fromEntries(Object.entries(cards).map(([id, [monster, slot, ...bonuses]]) =>
    [id, [monster, slot, ...bonuses.map(([key, amount]) => key + ":" + amount)]]));
  assert.deepEqual(effects, {
    4194: ["rybio", "armor", "counterStunChance:0.03"], 4222: ["skel_prisoner", "armor", "counterSleepChance:0.03"],
    4268: ["injustice", "weapon", "sonicBlowChance:0.08"], 4275: ["zombie_prisoner", "shoes", "undeadExp:0.1"],
    4277: ["zealotus", "shield", "luk:2", "performerDamage:0.1"], 4329: ["phendark", "weapon", "humanDrain:0.01"],
  });
  for (const id of Object.keys(cards)) {
    assert.ok(read(manifest.cards[id].image).length);
    for (const bonus of cards[id].slice(2)) if (bonus[2]) assert.equal(new Set(bonus[2]).size, 5, id);
  }
});

test("base DEX 77 triples the Rybio stun chance, and Zealotus only raises the two performer attacks", () => {
  for (const [dex, chance] of [[76, .03], [77, .09]]) {
    const stats = { ext: { counterStunChance: PRISON_STUN.chance } };
    applyKnightsCardStats(stats, { dex });
    assert.ok(Math.abs(stats.ext.counterStunChance - chance) < 1e-9);
  }
  const ext = { performerDamage: .1 };
  assert.deepEqual(["arrow_vulcan", "dissonance", "atk_bow"].map(src => prisonCardDamage(ext, { src })), [1.1, 1.1, 1]);
  assert.equal(prisonCardDamage(ext, { src: "dissonance", final: true }), 1);
  assert.equal(prisonCardDamage({}, { src: "dissonance" }), 1);
});

test("Injustice casts Sonic Blow on physical hits at most once a second; Phendark drains melee hits on Demi-Humans", () => {
  const casts = [], healed = [];
  const game = { time: 0, hp: 50, player: {}, stats: { ext: { sonicBlowChance: .08, humanDrain: .01 } },
    schedule: (_, run) => run(), stealLife: amount => healed.push(amount) };
  const enemy = { hp: 100 };
  const hit = (tags, { race = "demon", roll = 0, ...options } = {}) => prisonCardHit(game, enemy, 200, options,
    { tags, race, random: () => roll, sonicBlow: () => ({ fire: (_, aim) => casts.push(aim.e) }) });
  hit(["magic"]);
  hit(["physical"], { roll: .08 });
  hit(["physical"], { part: "Rebote" });
  assert.equal(casts.length, 0);
  hit(["physical"], { roll: .079 });
  hit(["physical"]);
  assert.deepEqual(casts, [enemy]);
  game.time = 1;
  hit(["physical"]);
  assert.equal(casts.length, 2);
  assert.deepEqual(healed, []);
  hit(["physical"], { race: "demihuman" });
  hit(["melee", "magic"], { race: "demihuman" });
  hit(["melee", "physical"], { race: "demihuman" });
  assert.deepEqual(healed, [2]);
  // Team PvP still hunts monsters by race. In a duel the target is always a player.
  game.pvp = {};
  hit(["melee", "physical"]);
  hit(["melee", "physical"], { race: "demihuman" });
  assert.deepEqual(healed, [2, 2]);
  game.pvp = { duel: true };
  hit(["melee", "physical"]);
  hit(["physical"]);
  assert.deepEqual(healed, [2, 2, 2]);
});

test("physical counters stun or put regular attackers to sleep, never bosses or players", () => {
  const game = { time: 10, hp: 1, stats: { ext: { counterStunChance: .03, counterSleepChance: .03 } } };
  const attacker = boss => ({ def: { boss }, stunUntil: 0, sleepUntil: 0 });
  const roll = (value, boss) => {
    const enemy = attacker(boss);
    prisonCardCounter(game, enemy, () => value);
    return [enemy.stunUntil, enemy.sleepUntil];
  };
  assert.deepEqual(roll(.029), [10 + PRISON_STUN.seconds, 10 + PRISON_SLEEP.seconds]);
  assert.deepEqual(roll(.03), [0, 0]);
  assert.deepEqual(roll(0, "mvp"), [0, 0]);
  game.pvp = {};
  assert.deepEqual(roll(0), [0, 0]);
});

test("the prison repeats nothing the Chivalry hall drops, and Zealotus carries a whip", () => {
  const hall = new Set(Object.values(KNIGHTS_GEAR).flat().map(drop => drop.id));
  const drops = Object.values(gear).flat().map(drop => drop.id);
  assert.deepEqual(drops.filter(id => hall.has(id)), []);
  assert.equal(gear.zealotus[0].id, 1964);
  for (const id of ["rybio_boss", "injustice_boss", "zealotus"]) {
    assert.ok(gear[id].reduce((sum, drop) => sum + drop.rate, 0) <= 700, id);
  }
});
