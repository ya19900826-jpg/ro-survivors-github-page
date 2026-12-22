import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import { readFileSync, readdirSync } from "node:fs";
import { createHash } from "node:crypto";
import { bossAttackRate } from "../ro-survivors-frontend-2026-12-02/standalone-boss-fury.js";
import { GLAST_HEIM_WAVES, GLAST_HEIM_MOB_LEVELS, GLAST_HEIM_MINI_STATS } from "../ro-survivors-frontend-2026-12-02/standalone-glast-heim.js";

const assets = new URL("../ro-survivors-frontend-2026-12-02/assets/", import.meta.url);
const json = path => JSON.parse(readFileSync(new URL(path, assets)));
const manifest = json("manifest.json");
const data = readFileSync(new URL("../build/soul_linker-JI7_ZzFw.js", assets), "utf8");
const main = readFileSync(new URL("../build/main-B5fPZH1M.js", assets), "utf8");
const read = path => readFileSync(new URL(path, assets));
const sha = bytes => createHash("sha256").update(bytes).digest("hex");
const folder = "maps/gl_chyard/", map = json(folder + "map.json");
const provenance = json(folder + "import-provenance.json");
// Client sprite names of the Glast Heim residents that used to borrow recoloured sprites.
const NATIVE = { ghoul: "ghoul", wraith: "wraith", khalitzburg: "khalitzburg", abysmal_knight: "knight_of_abyss", dark_lord: "dark_lord" };

test("Glast Heim follows Labyrinth Forest and unlocks after Baphomet at GS 460", () => {
  const ids = [...main.matchAll(/\{id:"([a-z_0-9]+)",name:"[^"]+",place:/g)].map(match => match[1]);
  assert.equal(ids[ids.indexOf("labyrinth") + 1], "glast_heim");
  assert.match(main, /\{id:"glast_heim",name:"Castillo de Glast Heim",place:"Al noroeste de Geffen",levels:"52–56",tier:3,gsMin:460,\.\.\.sn\("glast_heim"\)\}/);
  assert.match(data, /bosses:\[\{t:180,id:"skeleton_general"\},\{t:360,id:"abysmal_knight"\},\{t:540,id:"dark_lord"\}\]/);
});

test("every shipped Glast Heim output is covered by the client import provenance", () => {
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
  for (const directory of [folder, "sprites/glast_heim/", "sounds/glast_heim/"]) collect(directory);
  files.push("bgm/glast_heim.mp3");
  assert.deepEqual(provenance.outputs.map(output => output.file).sort(), files.sort());
  for (const output of [...provenance.outputs, ...provenance.sharedOutputs]) {
    const bytes = read(output.file);
    assert.equal(bytes.length, output.bytes, output.file);
    assert.equal(sha(bytes), output.sha256, output.file);
  }
  assert.ok(provenance.sources.some(source => source.file.endsWith("/" + map.minimapSource)));
  assert.match(provenance.notes, /no generated artwork or custom recoloring/);
});

test("Glast Heim plays on the native Churchyard with the client's Glast Heim BGM", () => {
  // gl_chyard is Dark Lord's floor: an open ring of paths in one walkable component.
  assert.equal(map.name, "gl_chyard");
  assert.equal(map.source, "gl_chyard");
  assert.equal(manifest.maps.gl_chyard, "maps/gl_chyard/map.json");
  assert.ok(provenance.map.walkableCells > 50000, provenance.map.walkableCells);
  assert.ok(provenance.map.discardedDisconnectedCells < provenance.map.walkableCells / 50);
  for (const file of ["gl_chyard.gnd", "gl_chyard.gat", "gl_chyard.rsw"]) {
    assert.ok(provenance.sources.some(source => source.file.endsWith("/data/" + file)), file);
  }
  // The recoloured Prontera castle stand-in is gone.
  assert.equal(manifest.maps.glast_01, undefined);
  assert.equal(provenance.bgm.track, "40.mp3");
  assert.equal(manifest.bgm.glast_heim, "bgm/glast_heim.mp3");
  const bgm = read(manifest.bgm.glast_heim);
  assert.ok(provenance.sources.some(source => source.file === "extracted/app/BGM/40.mp3" && source.sha256 === sha(bgm)));
  assert.match(data, /glast_heim:\{map:"gl_chyard",bgm:"glast_heim",waves:glO,mobLevels:GLAST_HEIM_MOB_LEVELS,runLength:720,bossStats:GLAST_HEIM_MINI_STATS,mobExp:1\.78,jobCap:50,jobExp:3\.8,bosses:/);
  assert.match(data, /glO=GLAST_HEIM_WAVES,/);
  assert.doesNotMatch(data, /mood:"ruin"/);
  assert.doesNotMatch(main, /ruinMood/);
});

test("Glast Heim residents and bosses use their own client sprites and sounds, untinted", () => {
  assert.deepEqual(provenance.monsters.map(monster => monster.id).sort(), Object.keys(NATIVE).sort());
  for (const monster of provenance.monsters) {
    assert.equal(monster.source, `data/sprite/몬스터/${NATIVE[monster.id]}`);
    assert.equal(monster.directions, 8, monster.id);
    assert.equal(manifest.sprites[monster.id], `sprites/glast_heim/${monster.id}.json`);
    // WebGL devices load textures up to 4096 pixels a side.
    assert.ok(Math.max(...monster.atlasSize) <= 4096, monster.id);
    const sheet = json(manifest.sprites[monster.id]);
    assert.deepEqual(Object.keys(sheet.actions), ["idle", "walk", "attack", "hurt", "die"]);
    for (const action of Object.values(sheet.actions)) assert.equal(action.dirs.length, 8, monster.id);
    const definition = data.match(new RegExp(`Q\\(\\{id:"${monster.id}",[^}]*\\}\\)`))?.[0];
    assert.ok(definition, monster.id);
    assert.doesNotMatch(definition, /sprite:|tint:|scale:/, monster.id);
  }
  // Every sound event of the imported sprites points at a shipped client sound.
  for (const id of Object.keys(NATIVE)) {
    const sounds = Object.values(json(manifest.sprites[id]).actions).flatMap(action => Object.values(action.sounds));
    assert.ok(sounds.length, id);
    for (const sound of sounds) assert.ok(manifest.sounds[sound] && read(manifest.sounds[sound]).length, sound);
  }
  // Combat stats and drops stay as they were.
  assert.match(data, /Q\(\{id:"ghoul",name:"Ghoul",level:52,hp:6200,speed:70,damage:44,exp:30,radius:18,undead:!0\}\)/);
  assert.match(data, /Q\(\{id:"wraith",name:"Wraith",level:53,hp:5200,speed:115,damage:44,exp:30,radius:18,undead:!0\}\)/);
  assert.match(data, /Q\(\{id:"khalitzburg",name:"Khalitzburg",level:54,hp:7500,speed:105,damage:50,exp:34,radius:19,undead:!0\}\)/);
  assert.match(data, /Q\(\{id:"abysmal_knight",name:"Abysmal Knight",level:54,hp:32e4,speed:110,damage:72,exp:1e3,radius:32,boss:"mini",undead:!0\}\)/);
  assert.match(data, /Q\(\{id:"dark_lord",name:"Dark Lord",level:56,hp:26e5,speed:100,damage:130,exp:3800,radius:42,boss:"mvp",undead:!0,lootRolls:2\}\)/);
  assert.match(data, /ghoul:\[\{id:2608,rate:20\},\{id:2212,rate:20\}\],wraith:\[\{id:2609,rate:20\},\{id:2333,rate:5\}\],khalitzburg:\[\{id:1163,rate:4\},\{id:2609,rate:20\}\],abysmal_knight:\[\{id:1163,rate:150\}/);
  // Skeleton General already ships the client's own skeleton_general animation.
  assert.equal(manifest.sprites.skeleton_general, "sprites/skeleton_general.json");
});

test("every Glast Heim regular has a sprite and counts as a Lv 52–56 monster for EXP on this stage only", () => {
  const regulars = new Set(GLAST_HEIM_WAVES.flatMap(wave => wave.pool));
  assert.deepEqual(Object.keys(GLAST_HEIM_MOB_LEVELS).sort(), [...regulars].sort());
  for (const [id, level] of Object.entries(GLAST_HEIM_MOB_LEVELS)) assert.ok(level >= 52 && level <= 56, id);
  for (const id of regulars) {
    const sprite = data.match(new RegExp(`Q\\(\\{id:"${id}",[^}]*?sprite:"([a-z_0-9]+)"`))?.[1] ?? id;
    assert.ok(manifest.sprites[sprite], `${id} uses missing sprite ${sprite}`);
  }
  assert.match(data, /Q\(\{id:"dark_lord",name:"Dark Lord",level:56,/);
  // Other stages keep the shared monster levels.
  assert.match(data, /Q\(\{id:"skeleton",name:"Skeleton",level:26,/);
  assert.match(data, /Q\(\{id:"skeleton_general",name:"Skeleton General",level:27,/);
});

test("Glast Heim scales HP and damage by encounter without changing the shared monsters", () => {
  const Xe = {};
  const context = vm.createContext({ Xe, Q: def => { Xe[def.id] = def; } });
  for (const id of ["skeleton_general", "abysmal_knight"]) {
    const from = data.indexOf(`Q({id:"${id}"`);
    vm.runInContext(data.slice(from, data.indexOf(";", from) + 1), context);
  }
  vm.runInContext(main.slice(main.indexOf("const stageEnemyDefinitions="), main.indexOf("function restoreStageVictory(")), context);
  const script = { bossStats: GLAST_HEIM_MINI_STATS };
  for (const [id, level, hp, damage] of [
    ["skeleton_general", 54, 1400000, 94], ["abysmal_knight", 55, 1700000, 97],
  ]) {
    const def = context.stageEnemyDefinition(script, id);
    assert.deepEqual([def.level, def.hp, def.damage], [level, hp, damage]);
    for (const scale of [.5, .7, 1.4, 1.75]) {
      const scaled = Math.round(def.hp * scale);
      assert.equal(context.expeditionHp(scaled, script, id), scaled);
    }
    assert.equal(context.stageEnemyDefinition({}, id), Xe[id]);
  }
  const payon = Xe.skeleton_general;
  assert.deepEqual([payon.level, payon.hp, payon.damage], [27, 71250, 46]);
  assert.equal(context.expeditionHp(Math.round(payon.hp * .7), {}, payon.id), 47381);
});

test("Glast Heim's gear drops carry a ★ effect", () => {
  const start = data.indexOf(",XO={");
  const xo = data.slice(start, data.indexOf("}", start));
  assert.match(xo, /2115:\["armor"\]/);
  assert.match(xo, /2614:\["hp"\]/);
});

test("boss meteors lock on once, warn before impact and stop on death or phase change", () => {
  const scheduled = [], zones = [], impacts = [];
  const scope = vm.createContext({
    bossAttackRate, Ze() {}, ee: Math.cos, Q: Math.sin,
    ke: (_game, _boss, zone, warning, hit, impact) => zones.push({ zone, warning, hit, impact }),
    je: (_game, fx) => impacts.push(fx), xt: name => name,
    ue: (_game, _boss, mult) => impacts.push(mult),
    Fe() {}, H: { play() {} },
  });
  const from = main.indexOf("function bossMeteorStorm(");
  const to = main.indexOf("function glz(", from);
  vm.runInContext(main.slice(from, to), scope);
  const boss = { setState() {}, dead: false };
  const game = { schedule: (at, run) => scheduled.push({ at, run }) };
  let aimCalls = 0;
  const context = { aim: () => ({ x: ++aimCalls * 100, y: 80 }), rnd: () => 0.5 };
  scope.bossMeteorStorm(game, boss, context);
  assert.equal(aimCalls, 1);
  assert.equal(scheduled.length, 7);
  const casts = scheduled.splice(0);
  casts[0].run();
  assert.equal(zones[0].warning, 1250);
  assert.equal(zones[0].zone.x, 100);
  assert.equal(zones[0].zone.y, 80);
  assert.equal(scheduled[0].at, 0.75);
  assert.deepEqual(impacts, []);
  scheduled.shift().run();
  zones[0].hit();
  assert.deepEqual(impacts, ["str_meteor3", 1.9]);
  casts[1].run();
  boss.tierFury = true;
  scheduled.shift().run();
  for (const event of casts.slice(2)) event.run();
  assert.equal(zones.length, 2);
  assert.deepEqual(impacts, ["str_meteor3", 1.9]);

  scope.bossMeteorStorm(game, boss, context);
  const furyCasts = scheduled.splice(0);
  assert.equal(furyCasts.length, 7);
  assert.equal(furyCasts[1].at, casts[1].at / 2);
  furyCasts[0].run();
  assert.equal(scheduled[0].at, 0.125);
  boss.dead = true;
  scheduled.shift().run();
  for (const event of furyCasts.slice(1)) event.run();
  assert.equal(zones.length, 3);
  assert.deepEqual(impacts, ["str_meteor3", 1.9]);
});

test("area silence warns at a fixed point, interrupts skills and keeps basic attacks running", () => {
  const buffs = new Map(), casts = [], updates = [], zones = [];
  const scope = vm.createContext({
    DARK_LORD_SILENCE_RADIUS: 350,
    ke: (_game, _boss, zone, warning, hit) => zones.push({ zone, warning, hit }),
    Fe() {},
  });
  const from = main.indexOf("function darkLordAreaSilence(");
  const to = main.indexOf("function glz(", from);
  vm.runInContext(main.slice(from, to), scope);
  const weaponStart = main.indexOf("applyDarkLordSilence(duration) {");
  const weaponEnd = main.indexOf("addBuff(e,t,s,n,o){", weaponStart);
  const methods = vm.runInContext("({" + main.slice(weaponStart, weaponEnd)
    .replace(/\n(canUseRunWeapon|updateRunWeapons|renderSilenceMark)\(/g, ",\n$1(") + "})", scope);
  const game = {
    ...methods, player: { dead: false }, basicAttack: "sword", stats: { ext: {} },
    addBuff: (id, value, duration, skill) => buffs.set(id, { value, duration, skill }),
    buffValue: id => buffs.get(id)?.value ?? 0,
    weapons: [
      { id: "sword", update: () => updates.push("sword") },
      { id: "bash", casting: true, timer: 1, endCast: (_game, completed) => casts.push(completed),
        update: () => updates.push("bash") },
    ],
  };
  const boss = { x: 120, y: 150, setState() {} };
  scope.darkLordAreaSilence(game, boss);
  assert.deepEqual(buffs.size, 0, "players have time to dodge");
  assert.equal(zones[0].warning, 1400);
  assert.equal(zones[0].zone.r, 350);
  assert.equal(zones[0].zone.x, 120);
  assert.equal(zones[0].zone.purple, true);
  zones[0].hit();
  assert.deepEqual(buffs.get("silence"), { value: 1, duration: 3, skill: "dark_lord_silence" });
  assert.deepEqual(casts, [false]);
  game.updateRunWeapons(0.25);
  assert.deepEqual(updates, ["sword"]);
  assert.equal(game.weapons[1].timer, 0.75);
  buffs.delete("silence");
  game.updateRunWeapons(0.25);
  assert.deepEqual(updates, ["sword", "sword", "bash"]);
  game.stats.ext.silenceResist = .5;
  zones[0].hit();
  assert.equal(buffs.get("silence").duration, 1.5);
  assert.deepEqual(casts, [false, false]);
});
