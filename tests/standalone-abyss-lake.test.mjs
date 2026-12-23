import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import {
  ABYSS_FLOORS, ABYSS_ID, ABYSS_NAME, ABYSS_HINT, ABYSS_STAGE as stage, ABYSS_MONSTERS as monsters, ABYSS_GEAR as gear,
  ABYSS_TRAITS as traits, abyssText, HEADS, headAngles, DRAGON_FEAR, pushProgress,
  registerAbyssCards, abyssCardDamage, abyssMagicWard, abyssCardCounter, DETALE_WARD, NOVUS_BLIND,
} from "../ro-survivors-frontend-2026-12-02/standalone-abyss-lake.js";
import { PRISON_GEAR, PRISON_MONSTERS, PRISON_STAGE } from "../ro-survivors-frontend-2026-12-02/standalone-glast-heim.js";
import { usesSweptMovement } from "../ro-survivors-frontend-2026-12-02/standalone-pyramid.js";
import { ABYSS_RAID, PARTY_STAGES } from "../ro-survivors-frontend-2026-12-02/standalone-party-protocol.js";

const assets = new URL("../ro-survivors-frontend-2026-12-02/assets/", import.meta.url);
const read = name => readFileSync(new URL(name, assets));
const json = name => JSON.parse(read(name));
const manifest = json("manifest.json");
const folder = "maps/abyss_lake/";
const map = json(manifest.maps[stage.map]);
const provenance = json(folder + "import-provenance.json");

test("the cave loads its native map, preview, sounds and complete directional animations", () => {
  assert.equal(map.source, "abyss_lake");
  assert.deepEqual(provenance.map.floors.map(f => [f.source, f.left, f.top, f.left + f.width, f.top + f.height]),
    ABYSS_FLOORS.map((f, i) => ["abyss_0" + (i + 1), f.x0, f.y0, f.x1, f.y1]));
  assert.ok(read("stages/" + ABYSS_ID + ".jpg").length);
  assert.ok(read(manifest.bgm[stage.bgm]).length);
  for (const { file, sha256 } of [...provenance.outputs, ...provenance.sharedOutputs]) {
    assert.equal(createHash("sha256").update(read(file)).digest("hex"), sha256, file);
  }
  for (const { id } of monsters) {
    const { actions, frames } = json(manifest.sprites[id]);
    for (const key of ["idle", "walk", "attack", "hurt", "die"]) {
      const action = actions[key];
      assert.equal(action.dirs.length, 8, id);
      for (const dir of action.dirs) assert.ok(dir.length && dir.every(i => frames[i]), id);
      for (const sound of Object.values(action.sounds)) assert.ok(read(manifest.sounds[sound]).length, id);
    }
  }
});

test("each floor is one reachable area inside the camera margin and starts on open ground", () => {
  const { w, h, file } = map.collision;
  const mask = read(folder + file);
  assert.ok(usesSweptMovement({ script: stage }));
  const cell = ([x, y]) => y * w + x;
  assert.deepEqual(stage.start, ABYSS_FLOORS[0].start);
  // The floors are not connected: only the raid moves the party between them.
  const visited = new Set();
  for (const { start, x0, y0, x1, y1 } of ABYSS_FLOORS) {
    const floor = new Set([cell(start)]);
    for (const i of floor) {
      const x = i % w, y = Math.floor(i / w);
      assert.ok(x >= x0 && x < x1 && y >= y0 && y < y1);
      for (const n of [i - w, i + w, i - 1, i + 1]) if (mask[n]) floor.add(n);
    }
    assert.ok(floor.size > 10000);
    for (const i of floor) visited.add(i);
    for (let dy = -10; dy <= 10; dy++) for (let dx = -10; dx <= 10; dx++) assert.ok(mask[cell([start[0] + dx, start[1] + dy])]);
  }
  for (const i of visited) {
    assert.equal(mask[i], 1);
    const x = i % w, y = Math.floor(i / w);
    assert.ok(x >= 14 && x < w - 14 && y >= 14 && y < h - 14, `cell ${x},${y} is inside the camera margin`);
  }
  assert.equal(visited.size, mask.reduce((n, bit) => n + bit, 0));
});

test("one step above the Underprison, with local levels, traits, names and gear for every encounter", () => {
  assert.equal(abyssText("zh-TW", ABYSS_NAME), "深淵湖地下洞穴");
  assert.equal(ABYSS_ID, ABYSS_RAID);
  assert.equal(PARTY_STAGES.includes(ABYSS_ID), false, "a large expedition is not in the regular picker");
  assert.deepEqual(ABYSS_FLOORS.map(f => abyssText("zh-TW", f.name)), ABYSS_FLOORS.map(f => f.title));
  assert.ok(Math.abs(stage.mobCurve.mult / PRISON_STAGE.mobCurve.mult - 1.12) < 1e-9);
  assert.ok(Math.abs(stage.mobCurve.hpMult / PRISON_STAGE.mobCurve.hpMult - 1.10) < 1e-9);
  assert.ok(stage.mobExp > PRISON_STAGE.mobExp);
  const before = PRISON_MONSTERS.filter(m => m.boss);
  monsters.filter(m => m.boss).forEach((boss, i) => {
    for (const key of ["hp", "damage", "exp"]) assert.ok(boss[key] > before[i][key], boss.id + " " + key);
  });
  assert.deepEqual(stage.bosses.map(b => b.id), monsters.filter(m => m.boss).map(m => m.id));
  assert.equal(monsters.find(m => m.id === "detale").boss, "mvp");
  assert.deepEqual(new Set(stage.waves.flatMap(w => w.pool)), new Set(monsters.filter(m => !m.boss).map(m => m.id)));
  let end = 0;
  for (const w of stage.waves) {
    assert.equal(w.from, end);
    assert.ok(w.to > w.from && w.maxAlive > 0 && w.perSecond > 0);
    end = w.to;
  }
  assert.equal(end, stage.runLength);
  // zh-TW names follow the Taiwan client's card names (idnum2itemdisplaynametable.txt).
  assert.deepEqual(Object.fromEntries(monsters.map(m => [m.id, abyssText("zh-TW", m.name)])), {
    novus: "諾博斯", novus_yellow: "黃諾博斯", ferus: "紅貝勒斯", ferus_green: "綠貝勒斯", acidus_silver: "灰俄希托斯",
    dragon_egg: "龍蛋", acidus: "俄希托斯", hydrolancer: "三頭龍", detale: "迪塔勒泰晤勒斯",
  });
  for (const { id, name, level } of monsters) {
    assert.ok(level >= 76 && level <= 80, id);
    for (const lang of ["en", "zh-TW", "pt-BR", "ja"]) for (const key of [name, ABYSS_HINT]) assert.ok(abyssText(lang, key), `${lang} ${key}`);
    assert.equal(traits[id][0], "dragon", id);
    assert.ok(gear[id].length && gear[id].every(({ id, rate }) => manifest.items[id] && rate > 0), id);
  }
  const egg = monsters.find(m => m.id === "dragon_egg");
  assert.deepEqual([egg.speed, egg.damage, egg.hatch.id], [0, 0, "novus"]);
});

test("the cave repeats nothing the Underprison drops and brings upper headgear, a rifle and dragon garments", () => {
  const prison = new Set(Object.values(PRISON_GEAR).flat().map(drop => drop.id));
  const drops = Object.values(gear).flat().map(drop => drop.id);
  assert.deepEqual(drops.filter(id => prison.has(id)), []);
  for (const id of [18893, 13152, 2526, 2527]) assert.ok(drops.includes(id), id);
  for (const id of ["acidus", "hydrolancer", "detale"]) {
    assert.ok(gear[id].reduce((sum, drop) => sum + drop.rate, 0) <= 700, id);
  }
});

test("three breaths leave room to stand between them, and Dragon Fear always pushes the same distance", () => {
  const angles = headAngles(0);
  assert.deepEqual(angles, [0, -HEADS.spread, HEADS.spread]);
  // At a normal casting distance the gap is wider than the hero.
  assert.ok(2 * 400 * Math.sin(HEADS.spread / 2) - HEADS.width > 48);
  assert.equal(pushProgress(0), 0);
  assert.equal(pushProgress(DRAGON_FEAR.pushMs), 1);
  assert.equal(pushProgress(9999), 1);
  assert.ok(pushProgress(DRAGON_FEAR.pushMs / 2) > .5);
});

test("the nine dragon cards use their client IDs, slots and effects", () => {
  const cards = {}, stat = key => amount => [key, amount];
  registerAbyssCards((id, monster, slot, bonuses) => { cards[id] = [monster, slot, ...bonuses]; }, {
    hp: stat("hp"), hpPct: stat("hpPct"), regen: stat("regen"), vit: stat("vit"), haste: stat("haste"),
    extra: (key, describe) => amount => [key, amount, describe(amount)], text: (...languages) => languages,
  });
  assert.deepEqual(Object.fromEntries(Object.entries(cards).map(([id, [monster, slot, ...bonuses]]) =>
    [id, [monster, slot, ...bonuses.map(([key, amount]) => key + ":" + amount)]])), {
    4378: ["acidus", "shoes", "hpPct:0.08"], 4379: ["acidus_silver", "headgear", "haste:0.03"],
    4380: ["ferus", "weapon", "wizardFireDamage:0.08"], 4381: ["ferus_green", "shoes", "vit:1", "hpPct:0.05"],
    4382: ["novus_yellow", "armor", "hp:60", "regen:1"], 4383: ["novus", "armor", "counterBlindChance:0.05"],
    4384: ["hydrolancer", "accessory", "spellBreakChance:0.08"], 4385: ["dragon_egg", "accessory", "dragonExp:0.1"],
    4386: ["detale", "armor", "magicResist:0.1", "magicWardChance:0.05"],
  });
  for (const id of Object.keys(cards)) {
    assert.ok(read(manifest.cards[id].image).length);
    for (const bonus of cards[id].slice(2)) if (bonus[2]) assert.equal(new Set(bonus[2]).size, 5, id);
  }
});

test("Detardeurus's ward lasts two seconds, Hydrolancer breaks one spell, and both work in player battles", () => {
  const game = { time: 10, stats: { ext: { magicWardChance: DETALE_WARD.chance } } };
  assert.equal(abyssMagicWard(game, () => .05), false);
  assert.equal(abyssMagicWard(game, () => .049), true);
  game.time = 11.99;
  assert.equal(abyssMagicWard(game, () => 1), true);
  game.time = 12;
  assert.equal(abyssMagicWard(game, () => 1), false);
  const breaker = { time: 0, stats: { ext: { spellBreakChance: .08 } } };
  assert.deepEqual([0, .08].map(roll => abyssMagicWard(breaker, () => roll)), [true, false]);
  assert.equal(abyssMagicWard(breaker, () => 1), false);
  assert.equal(abyssMagicWard({ ...breaker, pvp: {} }, () => 0), true);
});

test("Novus blinds ordinary attackers only, and Red Ferus raises the two wizard fire spells", () => {
  const blinded = [];
  const game = { hp: 1, stats: { ext: { counterBlindChance: NOVUS_BLIND.chance } }, applyStatus: (e, status) => blinded.push([e, status.blind]) };
  const mob = { def: {} };
  abyssCardCounter(game, mob, () => .05);
  abyssCardCounter(game, { def: { boss: "mini" } }, () => 0);
  abyssCardCounter({ ...game, pvp: {} }, mob, () => 0);
  assert.deepEqual(blinded, []);
  abyssCardCounter(game, mob, () => .049);
  assert.deepEqual(blinded, [[mob, NOVUS_BLIND.seconds]]);
  const ext = { wizardFireDamage: .08 };
  assert.deepEqual(["fire_pillar", "meteor_storm", "firebolt"].map(src => abyssCardDamage(ext, { src })), [1.08, 1.08, 1]);
  assert.equal(abyssCardDamage(ext, { src: "meteor_storm", final: true }), 1);
  assert.equal(abyssCardDamage({}, { src: "meteor_storm" }), 1);
});
