import { extensions } from "../ro-survivors-frontend-2026-12-02/extensions/index.js";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { createHash } from "node:crypto";
import vm from "node:vm";
import {
  ANT_NEST_STAGE, ANT_NEST_SCRIPT, ANT_HELL_MONSTERS, ANT_HELL_WAVES, ANT_HELL_TRAITS, ANT_HELL_TEXT,
  MAYA_PHASES, MAYA_EGGS, mayaPhase, mayaEggSpots, ANT_NEST_WORLD_LAYOUT, antHellText, mayaWorldGear, MAYA_WORLD_LOOT, WORLD_BOSS_BURROW_LOOT_CHANCE, mayaBurrowItem,
} from "../ro-survivors-frontend-2026-12-02/standalone-ant-hell.js";

const assets = new URL("../ro-survivors-frontend-2026-12-02/assets/", import.meta.url);
const json = path => JSON.parse(readFileSync(new URL(path, assets)));
const read = path => readFileSync(new URL(path, assets));
const sha = bytes => createHash("sha256").update(bytes).digest("hex");
const manifest = json("manifest.json");
const data = readFileSync(new URL("../build/soul_linker-JI7_ZzFw.js", assets), "utf8");
const main = readFileSync(new URL("../build/main-B5fPZH1M.js", assets), "utf8");
const folder = "maps/anthell02/", map = json(folder + "map.json");
const provenance = json(folder + "import-provenance.json");
// Asset id → client sprite. The enraged queen is the client's Illusion Maya.
const NATIVE = { maya: "maya", maya_enraged: "ill_maya", andre: "andre", deniro: "deniro", piere: "piere",
  soldier_andre: "soldier_andre", vitata: "vitata", giearth: "giearth", ant_egg: "ant_egg" };

test("Ant Hell is a special dungeon, not an expedition stage or Ms008 boss", () => {
  assert.equal(ANT_NEST_STAGE, "ant_nest");
  assert.doesNotMatch(main, /\{id:"ant_nest"/);
  // Registered after the Ms008 arena, whose all-bosses list is built from the stages before it.
  assert.match(data, /arena:\{theme:"prontera",eliteEvery:2\.9,chestCost:1\}\};u1\[ANT_NEST_STAGE\]=ANT_NEST_SCRIPT;/);
  // The old schedule is retained for suspended local runs only.
  assert.deepEqual(ANT_NEST_SCRIPT.bosses, [{ t: 120, id: "maya" }]);
  assert.deepEqual(ANT_NEST_WORLD_LAYOUT.bosses, [{ t: 0, id: "maya" }]);
  assert.equal(ANT_NEST_WORLD_LAYOUT.runLength, 900);
  assert.equal(ANT_NEST_WORLD_LAYOUT.waves[0].from, 0);
  assert.equal(ANT_NEST_WORLD_LAYOUT.keepWaves, true);
  assert.equal(ANT_NEST_SCRIPT.map, "anthell02");
  assert.equal(ANT_NEST_SCRIPT.bgm, "ant_hell");
  // The special dungeon panel offers Ms008 and both boss events, and the south gate launches whichever is chosen.
  assert.match(main, /huntModes=\{shared_boss:"world",\[ANT_NEST_STAGE\]:"dungeon"\}/);
  assert.match(main, /openSpecialDungeons\(characterId, \(_, stage = Ou\) => solo\(specialDungeonNpcName\(\), guard => launchSouthGateStage\(characterId, onBack, guard, stage, specialDungeonNpcName\(\)\)\), getParty\)/);
  assert.match(main, /function specialDungeonGo\(a,stage=Ou\)\{if\(stage===Ou\)return HV\(a\);/);
  assert.equal(antHellText("zh-TW","Nido de hormigas"), "螞蟻地獄");
  assert.doesNotMatch(main, /data-nest=|nestMode|Práctica del nido|巢穴練習/);
});

test("every shipped Ant Hell output is covered by the client import provenance", () => {
  assert.equal(provenance.installer, "RAGNAROK_261002.exe");
  assert.deepEqual(provenance.missing, []);
  const files = [];
  function collect(relative) {
    for (const entry of readdirSync(new URL(relative, assets), { withFileTypes: true })) {
      const path = relative + entry.name;
      if (entry.isDirectory()) collect(path + "/");
      else if (entry.name !== "import-provenance.json") files.push(path);
    }
  }
  for (const directory of [folder, "sprites/ant_hell/", "sounds/ant_hell/"]) collect(directory);
  files.push("bgm/ant_hell.mp3");
  assert.deepEqual(provenance.outputs.map(output => output.file).sort(), files.sort());
  for (const output of [...provenance.outputs, ...provenance.sharedOutputs]) {
    const bytes = read(output.file);
    assert.equal(bytes.length, output.bytes, output.file);
    assert.equal(sha(bytes), output.sha256, output.file);
  }
  assert.match(provenance.notes, /no generated artwork or custom recoloring/);
});

test("Ant Hell plays on the native anthell02 with the client's Ant Hell BGM", () => {
  assert.equal(map.name, "anthell02");
  assert.equal(manifest.maps.anthell02, "maps/anthell02/map.json");
  for (const file of ["anthell02.gnd", "anthell02.gat", "anthell02.rsw"])
    assert.ok(provenance.sources.some(source => source.file.endsWith("/data/" + file)), file);
  assert.equal(provenance.bgm.track, "46.mp3");
  assert.equal(manifest.bgm.ant_hell, "bgm/ant_hell.mp3");
  assert.match(data, /wX=\{anthell02:"Nido de hormigas",/);
  // The run starts on walkable ground in the open chamber, not on the cliff at the centre.
  const walk = read(folder + "walk.bin"), [x, y] = ANT_NEST_SCRIPT.start;
  assert.equal(walk.length, map.collision.w * map.collision.h);
  for (let dy = -4; dy <= 4; dy++) for (let dx = -4; dx <= 4; dx++)
    assert.equal(walk[(y + dy) * map.collision.w + x + dx], 1, `${x + dx},${y + dy}`);
});

test("Maya and the ants use their own client sprites, preloaded with the stage", () => {
  assert.deepEqual(provenance.monsters.map(monster => monster.id).sort(), Object.keys(NATIVE).sort());
  for (const monster of provenance.monsters) {
    assert.equal(monster.source, `data/sprite/몬스터/${NATIVE[monster.id]}`);
    assert.equal(monster.directions, 8, monster.id);
    assert.equal(manifest.sprites[monster.id], `sprites/ant_hell/${monster.id}.json`);
    assert.ok(Math.max(...monster.atlasSize) <= 4096, monster.id);
  }
  // Every monster but the enraged look is a game monster; the enraged look hangs off Maya's
  // definition so the stage preloader follows it.
  assert.deepEqual(ANT_HELL_MONSTERS.map(m => m.id).sort(), Object.keys(NATIVE).filter(id => id !== "maya_enraged").sort());
  const maya = ANT_HELL_MONSTERS.find(m => m.id === "maya");
  assert.equal(maya.boss, "mvp");
  assert.equal(maya.phaseSprite, "maya_enraged");
  assert.deepEqual([...maya.summons], ["ant_egg", "soldier_andre"]);
  const registered = {};
  extensions.installMonsters(registered);
  for (const mob of ANT_HELL_MONSTERS) assert.deepEqual(registered[mob.id], mob);
  assert.match(data, /extensions\.installMonsters\(_l\)/);
  for (const monster of ANT_HELL_MONSTERS) assert.ok(ANT_HELL_TRAITS[monster.id], monster.id);
  for (const wave of ANT_HELL_WAVES) for (const id of wave.pool) assert.ok(ANT_HELL_MONSTERS.some(m => m.id === id), id);
});

test("Maya's companion keeps the queen's native idle and walk cycles in its own small sheet", () => {
  const pet = json(manifest.sprites.maya_pet), queen = json(manifest.sprites.maya);
  assert.deepEqual(pet.actions, { idle: queen.actions.idle, walk: queen.actions.walk });
  assert.deepEqual(pet.frames.map(frame => frame.slice(2)), queen.frames.slice(0, 48).map(frame => frame.slice(2)));
  assert.equal(pet.image, "maya_pet.png");
  assert.ok(read("sprites/" + pet.image).length < read("sprites/ant_hell/maya.png").length);
  assert.equal(manifest.items[9149].name, "Maya Egg");
  assert.ok(read(manifest.items[9149].icon).length);
});

test("Maya owners roll one available item with the world hunt's 4:3:3 weights", () => {
  const rolls = [0, .39999, .4, .69999, .7, .99999].map(value => mayaWorldGear(() => value));
  assert.deepEqual(rolls, [2234, 2234, 2235, 2235, 2615, 2615]);
  for (const id of new Set(rolls)) {
    assert.ok(read(manifest.items[id].icon).length);
    assert.ok(data.includes(`ae(${id},`), `missing equippable item ${id}`);
  }
});

test("Maya's pending burrow effects stop when the hunt removes her", () => {
  const effects = [], scheduled = [];
  const game = { time: 0, addFx: fx => effects.push(fx), schedule: (_, fn) => scheduled.push(fn) };
  const queen = { x: 3, y: 5, view: {}, sprite: {} };
  let emerge;
  const attack = vm.runInNewContext(main.slice(main.indexOf("function N2("), main.indexOf("function O2(")) + "xp", {
    Fe() {}, be: class {}, H: { play() {} }, ke: (...args) => { emerge = args.at(-1); },
  });
  attack(2, 80, 1000, 2, false)(game, queen, { aim: () => ({ x: 12, y: 18 }) });
  scheduled[0]();
  queen.removed = true;
  queen.sprite = { set y(_) { assert.fail("Updating a removed sprite"); } };
  assert.equal(effects[0].update(100), true);
  emerge();
  scheduled[1]();
  assert.deepEqual([queen.x, queen.y], [3, 5]);
  assert.equal(effects.length, 1);
});

test("Maya's phases follow her HP: eggs from 66%, fury from 33%", () => {
  assert.deepEqual({ ...MAYA_PHASES }, { eggs: .66, enraged: .33 });
  assert.equal(mayaPhase(100, 100), 1);
  assert.equal(mayaPhase(67, 100), 1);
  assert.equal(mayaPhase(66, 100), 2);
  assert.equal(mayaPhase(34, 100), 2);
  assert.equal(mayaPhase(33, 100), 3);
  assert.equal(mayaPhase(0, 0), 3);
  assert.equal(MAYA_EGGS.hatchInto, "soldier_andre");
  let seed = 0;
  const spots = mayaEggSpots(1000, 1000, 4, () => (seed = (seed * 9301 + 49297) % 233280) / 233280);
  assert.equal(spots.length, 4);
  for (const spot of spots) {
    const distance = Math.hypot(spot.x - 1000, spot.y - 1000);
    assert.ok(distance >= MAYA_EGGS.spread[0] && distance <= MAYA_EGGS.spread[1], distance);
  }
  // Skills and phases are wired into the boss tables.
  assert.match(main, /const Ec=\{\s*maya:\[K\("Mandíbulas de la reina"/);
  assert.match(main, /antQueenFrom\(2,K\("Puesta de huevos"/);
  assert.match(main, /antQueenFrom\(3,K\("Carga de la reina",9,700,Qa\(640,120,1e3,2\.4,"dust",\{acidTrail:\{secs:3,mult:1\.2\}\}\)\)\)/);
  assert.match(main, /QF=\{maya:\[\{at:MAYA_PHASES\.eggs,name:"Época de puesta"/);
  assert.match(data, /reskin\(e\)\{if\(!Ma\.manifest\.sprites\[e\]\)return!1;/);
});

test("Ant Hell text exists in every game language", () => {
  const keys = Object.keys(ANT_HELL_TEXT["zh-TW"]);
  for (const lang of ["zh-TW", "en", "pt-BR", "ja"]) assert.ok(ANT_HELL_TEXT[lang], lang);
  for (const key of ["Nido de hormigas", "Puesta de huevos", "Furia de la reina"])
    for (const lang of ["zh-TW", "en", "pt-BR", "ja"]) assert.ok(antHellText(lang, key), `${lang}: ${key}`);
  assert.ok(keys.includes("Maya"));
  assert.equal(antHellText("es", "Maya"), undefined);
  for (const [lang, table] of Object.entries(ANT_HELL_TEXT)) {
    for (const [key, value] of Object.entries(table)) assert.equal(extensions.translate(lang, key), value);
  }
  assert.match(data, /extensions\.translate\(sa\.lang,t\)/);
});

test("a burrow drops her world loot by chance, picked by weight", () => {
  const seq = values => { let i = 0; return () => values[i++ % values.length]; };
  // With the first roll passing, the second picks by weight (Tiara 4, Crown 3, Safety Ring 3).
  assert.equal(mayaBurrowItem(1, seq([.99, 0])), 2234);
  assert.equal(mayaBurrowItem(1, seq([.99, .5])), 2235);
  assert.equal(mayaBurrowItem(1, seq([.99, .9])), 2615);
  // Every burrow: a 10% chance, no sure drop.
  assert.equal(WORLD_BOSS_BURROW_LOOT_CHANCE, .1);
  assert.equal(mayaBurrowItem(WORLD_BOSS_BURROW_LOOT_CHANCE, seq([.1, 0])), null);
  assert.equal(mayaBurrowItem(WORLD_BOSS_BURROW_LOOT_CHANCE, seq([.09, 0])), 2234);
  assert.deepEqual(MAYA_WORLD_LOOT.map(item => item.id), [2234, 2235, 2615]);
  let drops = 0;
  for (let i = 0; i < 2000; i++) drops += mayaBurrowItem(WORLD_BOSS_BURROW_LOOT_CHANCE) !== null;
  assert.ok(drops > 120 && drops < 290, String(drops));
});
