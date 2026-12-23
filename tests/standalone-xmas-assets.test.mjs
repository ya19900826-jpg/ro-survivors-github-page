import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { createHash } from "node:crypto";
import { PARTY_STAGES, validatePartyTrip, PARTY_DEFAULT_TRIP, FESTIVAL_BALLS } from "../ro-survivors-frontend-2026-12-02/standalone-party-protocol.js";
import { syncPartyFestivalBalls } from "../ro-survivors-frontend-2026-12-02/standalone-party-combat.js";
import {
  XMAS_MONSTERS, XMAS_WAVES, XMAS_SCRIPT, XMAS_BOSS_IDS, XMAS_GEAR_ROLES, XMAS_GEAR_DROPS, XMAS_STAGE_ENTRY, XMAS_NAMES_ZH, XMAS_TEXTS, XMAS_NPC,
  XMAS_WEATHER, XMAS_ICE, XMAS_STOCKING, XMAS_BALLS, XMAS_BALL_IDS, XMAS_BALL_BOSSES, XMAS_COSMETICS, XMAS_ITEM_NAMES, XMAS_PANEL,
  extendFestivalTables, registerXmasItemNames, registerXmasGearDrops, registerXmasTexts, applyXmasWeather, xmasOnIce, xmasIceStep,
  xmasIceFriction, xmasWhiteout,
} from "../ro-survivors-frontend-2026-12-02/standalone-xmas.js";
import { BIOLAB_GEAR, BIOLAB_STAGE } from "../ro-survivors-frontend-2026-12-02/standalone-biolab.js";

const assets = new URL("../ro-survivors-frontend-2026-12-02/assets/", import.meta.url);
const read = path => readFileSync(new URL(path, assets));
const json = path => JSON.parse(read(path));
const manifest = json("manifest.json");
const folder = "maps/xmas_fild01/", map = json(folder + "map.json");
const provenance = json(folder + "import-provenance.json");
const data = readFileSync(new URL("../build/soul_linker-JI7_ZzFw.js", assets), "utf8");
const main = readFileSync(new URL("../build/main-B5fPZH1M.js", assets), "utf8");
const sha = bytes => createHash("sha256").update(bytes).digest("hex");
// Lutie Field / Toy Factory residents from the client's navi_mob_tw.lub.
const builtins = readFileSync(new URL("../extensions/builtins.js", assets), "utf8");
const NATIVE_REGULARS = ["cookie_xmas", "marin", "garm_baby", "cookie", "cruiser", "mystcase"];

test("every shipped Lutie Field output is covered by the client import provenance", () => {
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
  for (const directory of [folder, "sprites/xmas/", "sounds/xmas/"]) collect(directory);
  files.push("bgm/xmas.mp3");
  assert.deepEqual(provenance.outputs.map(output => output.file).sort(), files.sort());
  for (const output of [...provenance.outputs, ...provenance.sharedOutputs]) {
    const bytes = read(output.file);
    assert.equal(bytes.length, output.bytes, output.file);
    assert.equal(sha(bytes), output.sha256, output.file);
  }
});

test("the Snow Festival plays on the native Lutie Field with the field's own BGM", () => {
  // The town map (xmas) has no monsters; Lutie's monsters live on the field around it.
  assert.equal(map.name, "xmas_fild01");
  assert.equal(manifest.maps.xmas, undefined);
  for (const file of ["xmas_fild01.gnd", "xmas_fild01.gat", "xmas_fild01.rsw"]) {
    assert.ok(provenance.sources.some(source => source.file.endsWith("/data/" + file)), file);
  }
  assert.ok(provenance.map.walkableCells > 25000, provenance.map.walkableCells);
  assert.equal(provenance.bgm.track, "55.mp3");
  assert.ok(provenance.sources.some(source => source.file === "extracted/app/BGM/55.mp3" && source.sha256 === sha(read(manifest.bgm.xmas))));
  assert.equal(XMAS_SCRIPT.map, "xmas_fild01");
  assert.ok(read("stages/xmas.jpg").length > 0);
});

test("the Snow Festival keeps the Lantern Festival's seasonal rules and boss schedule", () => {
  assert.match(data, /xmas:XMAS_SCRIPT,endless:\{/);
  assert.equal(XMAS_SCRIPT.season, true);
  assert.equal(XMAS_SCRIPT.rare.id, "garm");
  const lantern = data.match(/louyang:\{map:"festival".*?bosses:(\[.*?\])/)[1];
  const times = [...lantern.matchAll(/t:(\d+)/g)].map(match => Number(match[1]));
  assert.deepEqual(XMAS_SCRIPT.bosses.map(boss => boss.t), times);
  assert.equal(XMAS_SCRIPT.bosses.at(-1).id, "knight_of_windstorm");
  for (const id of XMAS_BOSS_IDS) assert.ok(XMAS_SCRIPT.bossHp[id] > 0, id);
  // Snow Festival bosses stay out of the Ms008 arena for now.
  assert.match(data, /t!=="goblin_king_t"&&!XMAS_BOSS_IDS\.includes\(t\)&&/);
  // Keep the saved Snow Festival index immediately after Biolabs.
  assert.match(main, /sn\(BIOLAB_ID\)\},\{\.\.\.XMAS_STAGE_ENTRY,\.\.\.sn\(XMAS_STAGE\)\}/);
  // The wiki lists each festival's ball cards under its own stage: the Lantern Festival's balls and the Christmas balls.
  assert.match(main, /for\(const o of s\.id==="louyang"\?Xl:s\.id===XMAS_STAGE\?XMAS_BALL_IDS:\[\]\)for\(const i of oR\[o\]\)/);
});

test("the Snow Festival is a Lv 68–72 tier 4 stage, one step above the Biolab", () => {
  assert.equal(XMAS_STAGE_ENTRY.tier, 4);
  assert.equal(XMAS_STAGE_ENTRY.levels, "68–72");
  assert.equal(XMAS_STAGE_ENTRY.gsMin, 0);
  // Regulars follow the shared Payon Cave curve one x1.12 step past the Biolab.
  assert.equal(XMAS_SCRIPT.mobCurve.like, "payon_cave");
  assert.ok(Math.abs(XMAS_SCRIPT.mobCurve.mult / BIOLAB_STAGE.mobCurve.mult - 1.12) < 1e-9);
  assert.equal(XMAS_SCRIPT.mobCurve.hpMult, BIOLAB_STAGE.mobCurve.hpMult);
  assert.equal(XMAS_SCRIPT.climb, undefined);
  assert.equal(XMAS_SCRIPT.hpClimb, undefined);
  const defs = new Map(XMAS_MONSTERS.map(monster => [monster.id, monster]));
  for (const id of XMAS_BOSS_IDS) {
    const boss = defs.get(id);
    assert.ok(boss.level >= 70 && boss.level <= 72, id);
    assert.equal(XMAS_SCRIPT.bossHp[id], boss.hp, id);
    assert.ok(boss.damage >= 103, id);
  }
  for (const id of NATIVE_REGULARS) assert.ok(defs.get(id).level >= 68, id);
  // Stormy Knight sits above the strongest earlier tier 4 MVP (Timeholder, 4.675M).
  assert.ok(defs.get("knight_of_windstorm").hp > 4675000);
});

test("Snow Festival waves only spawn Lutie residents with client sprites", () => {
  const defined = new Map(XMAS_MONSTERS.map(monster => [monster.id, monster]));
  for (const monster of provenance.monsters) {
    assert.equal(manifest.sprites[monster.id], `sprites/xmas/${monster.id}.json`);
    assert.ok(defined.has(monster.id) || monster.id === XMAS_NPC.sprite, monster.id);
  }
  for (const wave of XMAS_WAVES) {
    for (const id of wave.pool) assert.ok(NATIVE_REGULARS.includes(id), id);
  }
  for (const id of [...NATIVE_REGULARS, ...XMAS_BOSS_IDS]) {
    assert.ok(defined.has(id), id);
    assert.ok(manifest.sprites[id], id);
    assert.ok(XMAS_NAMES_ZH[defined.get(id).name], id);
  }
  assert.ok(manifest.sprites[XMAS_NPC.sprite]);
  // Tier 4 gear: every regular drops a Biolab first job's table, copied so neither can change the other.
  assert.deepEqual(Object.keys(XMAS_GEAR_DROPS).sort(), [...NATIVE_REGULARS].sort());
  const table = {};
  registerXmasGearDrops(table);
  for (const [id, source] of Object.entries(XMAS_GEAR_ROLES)) {
    assert.deepEqual(table[id], BIOLAB_GEAR[source], id);
    assert.notEqual(table[id], BIOLAB_GEAR[source]);
  }
  assert.match(builtins, /gearDrops: XMAS_GEAR_DROPS \}/);
});

test("Snow Festival texts translate every language without overriding the game's own", () => {
  const dictionaries = { en: { Lutie: "kept" }, "zh-TW": {}, "pt-BR": {}, ja: {} };
  registerXmasTexts(dictionaries);
  assert.equal(dictionaries.en.Lutie, "kept");
  for (const [source, byLang] of Object.entries(XMAS_TEXTS)) {
    for (const lang of Object.keys(dictionaries)) assert.ok(byLang[lang], `${source} ${lang}`);
  }
  assert.equal(dictionaries["zh-TW"]["Festival de la Nieve"], "薑餅城雪夜祭");
  assert.equal(dictionaries["zh-TW"].Lutie, "薑餅城");
});

test("Lutie Field snows instead of raining and lights its star tree at night", () => {
  // Star on the decorated tree plus the wreaths on the two houses, from the RSW instances.
  assert.equal(map.lights.length, 3);
  assert.ok(map.lights.some(light => Math.hypot(light.x - 5673, light.y - 5575) < 2));
  for (const [id, weather] of Object.entries(XMAS_WEATHER)) {
    assert.equal(weather.lightning, 0, id);
    assert.ok(XMAS_TEXTS[weather.name] || ["Despejado", "Nublado", "Niebla"].includes(weather.name), id);
  }
  assert.ok(XMAS_WEATHER.blizzard.rain > XMAS_WEATHER.snow.rain && XMAS_WEATHER.snow.rain > XMAS_WEATHER.light_snow.rain);
  assert.equal(xmasWhiteout(XMAS_WEATHER.light_snow.rain), 0);
  assert.ok(xmasWhiteout(XMAS_WEATHER.blizzard.rain) > .5);
  const other = { weather: "storm", view: {} };
  assert.equal(applyXmasWeather(other, "prt_fild08"), other);
  assert.equal(other.snow, undefined);
  const lutie = applyXmasWeather({ weather: "storm", view: {} }, "xmas_fild01");
  assert.equal(lutie.snow, true);
  assert.equal(lutie.weather, "clear");
  assert.deepEqual(lutie.cur, { ...XMAS_WEATHER.clear });
  // The weather class reads its table per instance; other fields keep rain and frogs.
  assert.match(main, /const i=\(this\.table\?\?Ll\)\[this\.weather\]/);
  assert.match(main, /drawRain\(e,t,s\)\{if\(this\.snow\)return drawXmasSnow\(this,e,t,s\);/);
  assert.match(main, /const n=!this\.snow&&\(s\.rain>\.3/);
});

test("the icy patches sit on open snowfield and make the player slide", () => {
  const walk = read(folder + map.collision.file), cell = 32;
  for (const patch of XMAS_ICE) {
    for (let y = patch.y - patch.r; y <= patch.y + patch.r; y += cell / 2) {
      for (let x = patch.x - patch.r; x <= patch.x + patch.r; x += cell / 2) {
        if ((x - patch.x) ** 2 + (y - patch.y) ** 2 > patch.r ** 2) continue;
        assert.equal(walk[Math.floor(y / cell) * map.collision.w + Math.floor(x / cell)], 1, `${patch.x},${patch.y}`);
      }
    }
  }
  const start = XMAS_SCRIPT.start.map(value => (value + .5) * cell);
  assert.equal(xmasOnIce(...start), false);
  const [patch] = XMAS_ICE;
  const game = { stageId: "xmas", player: { x: patch.x, y: patch.y } };
  assert.deepEqual(xmasIceStep(game, 1, 0, .05).map(v => Math.round(v * 100) / 100), [1, 0]);
  const coasting = xmasIceStep(game, 0, 0, .05);
  assert.ok(coasting[0] > .8 && coasting[0] < 1, String(coasting));
  let speed = 1;
  for (let i = 0; i < 40; i++) speed = xmasIceStep(game, 0, 0, .05)[0];
  assert.equal(speed, 0);
  game.player.x = start[0]; game.player.y = start[1];
  assert.deepEqual(xmasIceStep(game, 0, 0, .05), [0, 0]);
  assert.equal(xmasIceStep({ stageId: "louyang", player: { x: patch.x, y: patch.y } }, 0, 0, .05)[0], 0);
  assert.ok(xmasIceFriction(game, patch, .9) > .9);
  assert.equal(xmasIceFriction(game, { x: start[0], y: start[1] }, .9), .9);
  assert.ok(xmasIceFriction(game, { ...patch, kx: 0, ky: 20 }, .9) > .9);
  assert.equal(xmasIceFriction(game, { ...patch, kx: 0, ky: 0 }, .9), .9, "Without knockback the ice is not looked up");
  assert.match(main, /c=_\/_l,u=F\/_l\}\}\[c,u\]=xmasIceStep\(this,c,u,e\);xmasBlindStep\(this\)&&this\.events\.onAnnounce\(d\("¡Vuelves a ver!"\)\);const g=/);
  assert.match(main, /p\.kx\*=xmasIceFriction\(this,p,o\),p\.ky\*=xmasIceFriction\(this,p,o\),/);
});

test("every Snow Festival boss has its own translated skills and tier 4 damage", () => {
  const names = [];
  for (const id of XMAS_BOSS_IDS) {
    const list = main.match(new RegExp(`[,{]${id}:\\[(K\\(.*?)\\]\\s*[,}](?=[a-z_]+:\\[|Uy=)`))?.[1];
    assert.ok(list, id);
    names.push(...[...list.matchAll(/K\("([^"]+)"/g)].map(match => match[1]));
    // Tier 4 bosses hit with their own damage: no Festival skill bonus.
    assert.doesNotMatch(main, new RegExp(`const lO=\\{[^}]*\\b${id}:`), id);
  }
  // Snow Festival phases close the HP phase table (before ZF).
  const phases = main.match(/QF=\{.*?(,garm:\[\{at:.*?)\]\},ZF=/)[1];
  names.push(...[...phases.matchAll(/name:"([^"]+)"/g)].map(match => match[1]));
  assert.ok(names.length >= 30, String(names.length));
  for (const name of new Set(names)) {
    for (const lang of ["en", "zh-TW", "pt-BR", "ja"]) assert.ok(XMAS_TEXTS[name]?.[lang], `${name} ${lang}`);
  }
  // The gift-carrying duo enrages when one of them falls, like the Lantern Festival's.
  assert.match(main, /JF=new Set\(\["festival","xmas"\]\)/);
  assert.equal(XMAS_MONSTERS.find(m => m.id === "xmas_goblin").group, "xmas");
  assert.equal(XMAS_MONSTERS.find(m => m.id === "xmas_orc").group, "xmas");
});

test("the Snow Festival gacha items are imported from the client with their provenance", () => {
  const imported = json("parts/equip/xmas-import-provenance.json");
  assert.equal(imported.installer, "RAGNAROK_261002.exe");
  for (const output of imported.outputs) {
    const bytes = read(output.file);
    assert.equal(bytes.length, output.bytes, output.file);
    assert.equal(sha(bytes), output.sha256, output.file);
  }
  assert.ok(imported.sources.some(source => source.file.endsWith("iteminfo_new.lub")));
  const cosmetics = imported.items.filter(item => item.slot).map(item => item.id).sort((a, b) => a - b);
  assert.deepEqual(cosmetics, XMAS_COSMETICS.map(c => c.id).sort((a, b) => a - b));
  for (const cosmetic of XMAS_COSMETICS) {
    const item = imported.items.find(entry => entry.id === cosmetic.id);
    assert.equal(item.slot, cosmetic.slot, cosmetic.id);
    for (const gender of ["m", "f"]) {
      assert.equal(manifest.equipment.headgear[cosmetic.id][gender], `parts/equip/acc_${cosmetic.id}_${gender}.json`);
      const part = json(`parts/equip/acc_${cosmetic.id}_${gender}.json`);
      assert.equal(Object.keys(part.actions).length, 13, `${cosmetic.id} ${gender}`);
      for (const action of Object.values(part.actions)) {
        assert.equal(action.dirs.length, 8);
        for (const dir of action.dirs) for (const [frame] of dir) assert.ok(part.frames[frame], `${cosmetic.id} ${gender}`);
      }
    }
    assert.ok(manifest.items[cosmetic.id]?.icon, cosmetic.id);
  }
  // Truecolor headgear becomes a full-colour part (no palette), which the part loader draws as is.
  for (const id of [31132, 19685]) {
    for (const gender of ["m", "f"]) {
      const part = json(`parts/equip/acc_${id}_${gender}.json`);
      assert.equal(part.palette, undefined, `${id} ${gender}`);
      assert.ok(read(`parts/equip/${part.image}`).length > 0);
    }
  }
  assert.equal(json("parts/equip/acc_2236_m.json").palette, "acc_2236_m.pal.png");
  assert.match(data, /\[i,l\]=await Promise\.all\(\[mw\(n\+r\.image\),r\.palette\?mw\(n\+r\.palette\):null\]\)/);
  assert.match(data, /const m=l\?\(\(\)=>\{const d=Math\.min\(Math\.max\(0,e\),l\.height-1\)\*256\*4;[\s\S]*?return m\}\)\(\):i;/);
  for (const ball of XMAS_BALLS) {
    assert.ok(manifest.items[ball.item]?.icon && manifest.items[ball.fragment]?.icon, ball.name);
  }
  // Every imported item name has a translation in each of the game's item-name languages.
  for (const item of imported.items) {
    const name = manifest.items[item.id].name;
    for (const lang of ["zh-TW", "pt-BR", "ja"]) assert.ok(XMAS_ITEM_NAMES[name]?.[lang], `${name} ${lang}`);
  }
  const dictionaries = { "zh-TW": {}, "pt-BR": {}, ja: { "Santa's Hat": "kept" } };
  registerXmasItemNames(dictionaries);
  assert.equal(dictionaries.ja["Santa's Hat"], "kept");
  assert.equal(dictionaries["zh-TW"]["Christmas Gift"], "聖誕節禮物");
});

test("the Christmas gifts extend the Lantern Festival's gacha without changing it", () => {
  const items = [25761, 25764, 25759], fragments = [22682, 6481, 11723], names = ["a", "b", "c"], cards = [[1], [2], [3]], bosses = { bacsojin: 1 };
  extendFestivalTables({ items, fragments, names, cards, bosses });
  assert.deepEqual(items.slice(0, 3), [25761, 25764, 25759]);
  assert.deepEqual(XMAS_BALL_IDS, [3, 4, 5]);
  assert.deepEqual(items.slice(3), XMAS_BALLS.map(ball => ball.item));
  assert.deepEqual(fragments.slice(3), XMAS_BALLS.map(ball => ball.fragment));
  // The Lantern Festival's card lists are unchanged; the Christmas balls hold the Snow Festival boss cards.
  assert.deepEqual(cards.slice(0, 3), [[1], [2], [3]]);
  assert.deepEqual(cards.slice(3), [[4109, 4417, 4415, 4243, 95101, 95102], [4318], [4324]]);
  assert.equal(bosses.bacsojin, 1);
  for (const id of XMAS_BOSS_IDS) assert.ok(XMAS_BALL_IDS.includes(bosses[id]), id);
  assert.equal(bosses.knight_of_windstorm, 4);
  assert.equal(bosses.garm, 5);
  // Each gift's collection has its own cosmetics; the panel only shows the Christmas gifts, without incense.
  assert.deepEqual(new Set(XMAS_COSMETICS.map(c => c.ball)), new Set(XMAS_BALL_IDS));
  assert.deepEqual([...XMAS_PANEL.balls], XMAS_BALL_IDS);
  assert.equal(XMAS_PANEL.noIncense, undefined);
  assert.equal(XMAS_PANEL.stock, XMAS_STOCKING.item);
  assert.deepEqual(Object.keys(XMAS_PANEL.costs).map(Number), XMAS_BALL_IDS);
  for (const text of [XMAS_PANEL.title, XMAS_PANEL.subtitle, XMAS_PANEL.hint, XMAS_PANEL.stockTab, XMAS_PANEL.stockName, XMAS_PANEL.stockLight,
    XMAS_PANEL.stockMade, XMAS_PANEL.fragments, XMAS_PANEL.stockHint, ...XMAS_BALLS.map(ball => ball.name)]) {
    assert.ok(XMAS_TEXTS[text] || text === XMAS_PANEL.title, text);
  }
  // Bundle wiring: the Lantern Festival's own tables and panel defaults stay as they were.
  assert.match(main, /const Xl=\[0,1,2\],\$b=\{incense:\[20,10,5\],incenseChance:1\}/);
  assert.match(main, /Fc=\[25761,25764,25759\]/);
  assert.match(main, /extendFestivalTables\(\{items:Fc,fragments:vi,names:Xs,cards:oR,bosses:sR\}\)/);
  assert.match(main, /function x9\(a,e,t="gacha",cfg=null\)\{const BL=\(cfg==null\?void 0:cfg\.balls\)\?\?Xl/);
  assert.match(main, /function xmasPanel\(a\)\{x9\(isStandaloneGame\(\)\?xmasFestivalControls:null,\(\)=>xmasTrip\(a\),"gacha",XMAS_PANEL\)\}/);
  assert.match(data, /for\(const c of XMAS_COSMETICS\)As\(c\.ball,c\.slot,\[c\.id\]\);/);
  assert.match(data, /registerXmasItemNames\(\{"zh-TW":JL,"pt-BR":YL,ja:XL\}\)/);
});

test("Garm follows Stormy Knight like Evil Snake Lord: 20% of solo runs, every run with a stocking or in a party", () => {
  // Same odds as the Lantern Festival's rare boss and incense.
  const lanternRare = Number(data.match(/rare:\{id:"dark_snake_lord",t:846,chance:([.\d]+)\}/)[1]);
  const incense = Number(main.match(/\$b=\{incense:\[20,10,5\],incenseChance:([.\d]+)\}/)[1]);
  assert.deepEqual(XMAS_SCRIPT.rare, { id: "garm", t: 846, chance: lanternRare });
  assert.equal(lanternRare, .2);
  assert.equal(XMAS_STOCKING.chance, incense);
  assert.equal(XMAS_STOCKING.chance, 1);
  // A party always gets the rare boss of any seasonal stage, and no stocking is used.
  assert.match(main, /partyRareRoll\(\)\{if\(!this\.standaloneParty\|\|!this\.localStageLoot\|\|!this\.script\.season\|\|!this\.script\.rare\|\|this\.rareId\)return;this\.addRareBoss\(\)\}/);
  assert.match(XMAS_TEXTS[XMAS_PANEL.stockHint]["zh-TW"], /組隊時不需要掛許願襪：卡崙一定會出現，也不會消耗許願襪。/);
  assert.equal(XMAS_PANEL.rareChance, XMAS_SCRIPT.rare.chance);
  assert.equal(XMAS_PANEL.stockChance, XMAS_STOCKING.chance);
  assert.ok(XMAS_BOSS_IDS.includes("garm"));
  assert.ok(manifest.sprites.garm && manifest.sprites.garm_baby);
  const pup = XMAS_MONSTERS.find(m => m.id === "garm_pup");
  assert.equal(pup.sprite, "garm_baby");
  assert.ok(pup.fuse.touch);
  assert.match(main, /const xmas=s===XMAS_STAGE,incense=xmas\?useXmasStocking\(\):useLocalFestivalIncense\(\);/);
  assert.match(main, /this\.stageId===XMAS_STAGE\?\(xmasRitual\(this,n,o,SM\)/);
  assert.match(main, /xmasBlindStep\(this\)&&this\.events\.onAnnounce/);
  for (const text of ["Algo despierta en la nieve…", "¡Garm ha despertado!", "¡Vuelves a ver!", "¡Ceguera de la nieve! Ve junto al árbol o a una corona encendidos"]) {
    assert.ok(XMAS_TEXTS[text], text);
    assert.ok(main.includes(`d("${text}")`), text);
  }
});

test("the Snow Festival can be played in a party, and every member gets the boss's ball", () => {
  assert.ok(PARTY_STAGES.includes("xmas"));
  assert.equal(validatePartyTrip({ stage: "xmas", diff: PARTY_DEFAULT_TRIP.diff })?.stage, "xmas");
  // Party packets and the replica's ball ledger carry the Snow Festival's balls too.
  for (const ball of XMAS_BALL_IDS) assert.ok(FESTIVAL_BALLS.includes(ball), String(ball));
  const replica = { standaloneParty: true, localStageLoot: true, script: { season: true }, runBalls: [3] };
  syncPartyFestivalBalls(replica, [3, 3, 4, 5]);
  assert.deepEqual(replica.runBalls, [3, 3, 4, 5]);
  assert.match(main, /function xmasTrip\(a\)\{const e=st\(a\);if\(e\)\{if\(ce!=null&&ce\.inParty\(\)\)return U1\(e,XMAS_STAGE\);/);
  // A boss killed by another player still drops its ball for this member (the Lantern Festival's too).
  assert.match(main, /netKill\(e\)\{e\.netDeadSent=!0,e\.dead\|\|\(this\.zenyPayout\(e\),this\.replicaDeath\(e\)\);if\(!e\.netPaid\)this\.seasonBall\(e\);this\.payKill\(e\)\}/);
});

test("Santa also stands at the south gate, beside the Lantern Festival host, with the same panel", () => {
  assert.match(main, /const SOUTH_GATE_SERVICE_SHEETS = \[[^\]]*"npc_lantern_girl","npc_santa"\];/);
  assert.equal(XMAS_NPC.sprite, "npc_santa");
  assert.ok(main.includes('{ id:"xmas", sheet:XMAS_NPC.sprite, name:d(XMAS_NPC.name), action:d(XMAS_NPC.talk),'));
  assert.ok(main.includes('x9(xmasFestivalControls, () => solo(d(XMAS_NPC.name), guard => launchSouthGateStage(characterId, onBack, guard, XMAS_STAGE, d(XMAS_NPC.name))), "gacha", XMAS_PANEL)'));
});
