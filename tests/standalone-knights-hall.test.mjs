import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import {
  KNIGHTS_ID, KNIGHTS_NAME, KNIGHTS_STAGE as stage, KNIGHTS_MONSTERS as monsters,
  ALICE_EGG, ALIZA_EGG, ALIZA_PET,
  hallClearIds, hallChronicle, resumeKnightsHall,
  applyKnightsCardStats, knightsHpFactor, variableCastFactor,
  KNIGHTS_GEAR as gear, KNIGHTS_TRAITS as traits, lanceFormation, knightsText,
} from "../ro-survivors-frontend-2026-12-02/standalone-glast-heim.js";
import { BIOLAB_STAGE } from "../ro-survivors-frontend-2026-12-02/standalone-biolab.js";
import { usesSweptMovement } from "../ro-survivors-frontend-2026-12-02/standalone-pyramid.js";

const assets = new URL("../ro-survivors-frontend-2026-12-02/assets/", import.meta.url);
const read = name => readFileSync(new URL(name, assets));
const json = name => JSON.parse(read(name));
const manifest = json("manifest.json");
const folder = "maps/gl_knt01/";
const map = json(manifest.maps[stage.map]);
const provenance = json(folder + "import-provenance.json");

test("Chivalry loads its hall, preview, sound and complete directional animations", () => {
  assert.equal(map.source, "gl_knt01");
  assert.equal(map.name, stage.map);
  assert.ok(read("stages/" + KNIGHTS_ID + ".jpg").length);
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

test("the 9:00 MVP uses the Dark Illusion sprite and traits", () => {
  assert.deepEqual(stage.bosses.at(-1), { t: 540, id: "dark_illusion" });
  const boss = monsters.find(m => m.boss === "mvp");
  assert.equal(boss.id, "dark_illusion");
  assert.equal(knightsText("zh-TW", boss.name), "迷幻之王");
  assert.deepEqual(traits[boss.id], ["demon", "undead", "large"]);
  assert.equal(boss.undead, true);
  const sprite = json(manifest.sprites[boss.sprite ?? boss.id]);
  assert.equal(sprite.image, "dark_illusion.png");
  assert.ok(provenance.monsters.some(m => m.id === boss.id && m.source.endsWith("/dark_illusion")));
  assert.equal(boss.lootRolls, 2);
  assert.ok(!monsters.some(m => m.id === "abyss_commander"));
});

test("the former hall MVP carries over in saves and achievement counters exactly once", () => {
  const old = "abyss_commander", current = "dark_illusion";
  assert.deepEqual(hallClearIds(["dark_lord", old, current]), ["dark_lord", current]);
  const record = { kills: { [old]: 8, [current]: 2, dark_lord: 3 }, seen: ["mvp_abyss_commander_1", "clear_gl_knt01"] };
  const updated = hallChronicle(record);
  assert.deepEqual(updated, { kills: { [current]: 10, dark_lord: 3 }, seen: ["mvp_dark_illusion_1", "clear_gl_knt01"] });
  assert.deepEqual(hallChronicle(updated), updated);
  assert.equal(record.kills[old], 8);
  const saved = { bosses: [{ id: old, hp: 2000, tierFury: true }], nextBoss: 3, time: 598 };
  assert.deepEqual(resumeKnightsHall(saved).bosses, [{ id: current, hp: 2000, tierFury: true }]);
  assert.equal(saved.bosses[0].id, old);
  const countdown = resumeKnightsHall({ bosses: [], mvpsKilled: [old], killsBy: [["alice", 1], [old, 1]] });
  assert.deepEqual(countdown.mvpsKilled, [current]);
  assert.deepEqual(countdown.killsBy, [["alice", 1], [current, 1]]);
});

test("Alice's egg and companion use the native artwork and eight-direction timings", () => {
  const egg = manifest.items[ALICE_EGG];
  assert.equal(egg.name, "Alice Egg");
  const dimensions = file => {
    const png = read(file);
    return [png.readUInt32BE(16), png.readUInt32BE(20)];
  };
  assert.deepEqual(dimensions(egg.icon), [24, 24]);
  assert.deepEqual(dimensions(egg.art), [75, 100]);
  const pet = json(manifest.sprites.alice_pet);
  const original = json(manifest.sprites.alice);
  assert.ok(read("sprites/" + pet.image).length);
  assert.deepEqual(Object.keys(pet.actions), ["idle", "walk"]);
  for (const [key, action] of Object.entries(pet.actions)) {
    assert.equal(action.delay, original.actions[key].delay);
    assert.equal(action.dirs.length, 8);
    for (const dir of action.dirs) assert.ok(dir.length === 16 && dir.every(i => pet.frames[i]));
  }
});

test("Aliza has a native companion sheet and neutral egg", () => {
  assert.equal(ALIZA_EGG, 9120);
  assert.equal(knightsText("zh-TW", ALIZA_PET.petName), "愛麗莎");
  assert.equal(manifest.items[ALIZA_EGG].name, "Aliza Egg");
  for (const key of ["icon", "art"]) assert.equal(manifest.items[ALIZA_EGG][key], manifest.items[ALICE_EGG][key]);
  const pet = json(manifest.sprites.aliza_pet);
  assert.equal(pet.image, "aliza_pet.png");
  assert.ok(read("sprites/" + pet.image).length);
  assert.deepEqual(Object.keys(pet.actions), ["idle", "walk"]);
  for (const [key, action] of Object.entries(pet.actions)) {
    assert.equal(action.delay, 62.5);
    assert.equal(action.dirs.length, 8);
    for (const dir of action.dirs) {
      assert.equal(dir.length, key === "idle" ? 16 : 8);
      assert.ok(dir.every(i => pet.frames[i]));
    }
    for (const sound of Object.values(action.sounds)) assert.ok(read(manifest.sounds[sound]).length);
  }
});

test("the aisle joins the MVP to the entrance and both side lanes around the statues", () => {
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
  for (const y of [64, 78, 92, 106, 120]) {
    for (const x of [39, 74, 103]) assert.ok(visited.has(cell([x, y])));
    for (const x of [59, 89]) assert.equal(mask[cell([x, y])], 0);
  }
});

test("the five waves follow Biolabs and every encounter has a local level and gear drops", () => {
  assert.equal(knightsText("zh-TW", KNIGHTS_NAME), "古城騎士團 1 樓");
  assert.ok(Math.abs(stage.mobCurve.mult / BIOLAB_STAGE.mobCurve.mult - 1.12) < 1e-9);
  assert.ok(Math.abs(stage.mobCurve.hpMult / BIOLAB_STAGE.mobCurve.hpMult - 1.10) < 1e-9);
  assert.deepEqual(Object.fromEntries(monsters.filter(m => m.boss).map(m => [m.id, m.hp])), {
    whisper_boss: 2_695_000, mighty_raydric: 3_410_000, dark_illusion: 6_780_000,
  });
  const ids = new Set(stage.waves.flatMap(w => w.pool));
  assert.deepEqual(stage.rareMob, { id: "alice", t: 270, chance: .2 });
  assert.ok(!ids.has(stage.rareMob.id), "Alice must stay out of opening, mixed and horde pools");
  assert.deepEqual(new Set([...ids, stage.rareMob.id]), new Set(monsters.filter(m => !m.boss).map(m => m.id)));
  assert.deepEqual(stage.bosses.map(b => b.id), monsters.filter(m => m.boss).map(m => m.id));
  assert.deepEqual(stage.bosses.map(b => b.t), [180, 360, 540]);
  assert.equal(stage.bosses.at(-1).t + stage.mvpTime, stage.runLength);
  let end = 0;
  for (const w of stage.waves) {
    assert.equal(w.from, end);
    assert.ok(w.to > w.from && w.pool.length && w.maxAlive > 0 && w.perSecond > 0);
    end = w.to;
  }
  assert.equal(end, stage.runLength);
  for (const { id, name, level } of monsters) {
    assert.ok(level >= 68 && level <= 72, id);
    assert.ok(knightsText("zh-TW", name), name);
    assert.equal(traits[id].length, 3, id);
    assert.ok(gear[id].length && gear[id].every(({ id, rate }) => manifest.items[id] && rate > 0));
  }
});

test("the lance pattern locks to one point, leaving gaps along and across the hall", () => {
  const aim = { x: 1000, y: 900 };
  const lines = lanceFormation(aim, false);
  const cross = lanceFormation(aim, true);
  aim.x += 80;
  assert.deepEqual(lines.map(l => l.x), [840, 1000, 1160]);
  assert.ok(lines.every(l => !l.purple && l.w / 2 + 10 < 80 && l.y + l.len / 2 === 900));
  assert.equal(cross.length, 6);
  assert.ok(cross.every(l => l.purple));
  assert.deepEqual(cross.filter(l => l.ang === 0).map(l => l.y), [740, 900, 1060]);
});

test("Giant Whisper checks each base stat independently and ignores equipment attributes", () => {
  for (const stat of ["str", "vit", "luk"]) {
    const stats = { ext: { giantWhisper: 2 }, str: 99, vit: 99, luk: 99, atk: 50, critChance: 0 };
    applyKnightsCardStats(stats, { str: 79, vit: 79, luk: 79, [stat]: 80 });
    assert.equal(stats.atk, stat === "str" ? 90 : 50);
    assert.equal(stats.critChance, stat === "luk" ? .06 : 0);
    assert.equal(knightsHpFactor(stats.ext), stat === "vit" ? 1.06 : 1);
  }
});

test("Dark Illusion reduces cast time on its own and grants the Dark Lord HP bonus once", () => {
  for (const [darkIllusion, darkLordMeteorChance, hp, cast] of [
    [0, .1, 1, 1], [.2, 0, 1, .8], [.2, .1, 1.1, .8], [.2, .2, 1.1, .8], [.4, .2, 1.1, .6],
  ]) {
    const ext = { darkIllusion, darkLordMeteorChance };
    assert.ok(Math.abs(knightsHpFactor(ext) - hp) < 1e-9);
    assert.ok(Math.abs(variableCastFactor(ext) - cast) < 1e-9);
  }
});

test("Raydric Archer advertises its two permanent bonuses without a consumable", () => {
  assert.deepEqual(manifest.cards[4187].description.slice(0, 2), ["DEX +2.", "Basic attack speed +5%."]);
  assert.equal(manifest.items[12030], undefined);
});
