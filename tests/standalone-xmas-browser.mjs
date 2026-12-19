// Plays the Snow Festival (Lutie Field) stage end to end in an isolated browser:
// native map and BGM, snow weather and blizzard, sliding on the ice, Lutie-only waves, every boss in order, Stormy Knight's
// defeat, victory and settlement.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { readFile, mkdir, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import { XMAS_ICE, XMAS_SCRIPT, XMAS_WAVES } from "../ro-survivors-frontend-2026-12-02/standalone-xmas.js";
import { XMAS_BALL_CARDS } from "../ro-survivors-frontend-2026-12-02/standalone-xmas-cards.js";

const repo = fileURLToPath(new URL("../", import.meta.url));
const results = new URL("../test-results/", import.meta.url);
await mkdir(results, { recursive: true });
const server = spawn("python3", ["serve_local.py", "--no-browser", "--port", "0"], { cwd: repo });
const url = await new Promise((resolve, reject) => {
  let output = "";
  const timeout = setTimeout(() => reject(new Error("Local test server did not start")), 10000);
  server.stdout.on("data", data => {
    output += data;
    const match = output.match(/http:\/\/127\.0\.0\.1:\d+\//);
    if (match) { clearTimeout(timeout); resolve(match[0]); }
  });
  server.once("error", reject);
  server.once("exit", code => { if (code) reject(new Error(`Server exited: ${code}`)); });
});

// Test-only handles, added to the response in this isolated context only.
const hook = `
window.__roTest={OI,II,io,st,Pt,Yo,We,Ym,Xe,translate:d,phases:aA,festival:localFestivalControls,xmasControls:xmasFestivalControls,owned:Jv,cosmeticsOf:dx,openPanel:x9,xmasPanel,app:Es,getWorld:()=>W,close:cl,start:Zi,An,settle:Pc,
 hideGameover:()=>ve('gameover'),hideSplash:()=>Gt.hide(),stage:id=>pt[id],petTable:()=>$n,petEggs:()=>B5,petSave:Ln,petName:Aa,
 make(job,id='xmas-test'){
  const c={...OI(job),id,name:'聖誕測試',slot:0,job,look:{gender:'m',hair:1,hairColor:0,cloth:0},
   record:II(),createdAt:Date.now(),level:30,jobLevel:40};
  io(c);return st(id);
 }};`;

const chrome = process.env.CHROME_PATH ?? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
let browser;
try {
  browser = await chromium.launch({
    ...(existsSync(chrome) ? { executablePath: chrome } : {}),
    headless: true, args: ["--enable-unsafe-swiftshader"],
  });
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, serviceWorkers: "block" });
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", error => { errors.push(error.message); console.error("Page error:", error.message); });
  const main = await readFile(new URL("../ro-survivors-frontend-2026-12-02/build/main-B5fPZH1M.js", import.meta.url), "utf8");
  await page.route("**/build/main-B5fPZH1M.js", route => route.fulfill({ contentType: "text/javascript", body: main + hook }));
  await page.goto(url, { waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => window.__roTest && !document.querySelector("#sp-play").disabled, undefined, { timeout: 120000 });
  await page.evaluate(ice => { window.__roTest.app.ticker.stop(); window.__roTest.hideSplash(); window.__xmasIce = ice; }, XMAS_ICE);

  const natives = [...new Set(XMAS_WAVES.flatMap(wave => wave.pool))];
  const order = XMAS_SCRIPT.bosses.map(boss => boss.id);
  const report = await page.evaluate(async ({ natives, order }) => {
    const t = window.__roTest;
    const index = t.We.findIndex(stage => stage.id === "xmas");
    if (index < 0 || !t.We[index].season) throw Error("The Snow Festival is not a seasonal stage");
    const c = t.make("swordsman");
    if (!t.Ym(c, index).unlocked) throw Error("The Snow Festival should be open to every character");
    await t.start(c, undefined, { ...t.An, bank: 1 }, "xmas");
    const w = t.getWorld(); await w.world3d.whenReady(); w.god = true;
    if (w.map.name !== "xmas_fild01" || !w.walk) throw Error("Lutie Field did not load");
    // This run checks the regular schedule; Garm (rolled in 20% of runs) has his own run below.
    if (w.rareId) { w.script = { ...w.script, bosses: w.script.bosses.filter(b => b.id !== w.rareId) }; w.rareId = null; }
    const [sx, sy] = w.script.start.map(cell => (cell + .5) * 32);
    if (Math.hypot(w.player.x - sx, w.player.y - sy) > 64) throw Error("The run did not start on the open snowfield");
    if (w.script.bgm !== "xmas" || !w.script.season) throw Error("Snow Festival script is incomplete");
    const run = seconds => { for (let tick = 0; tick < seconds * 20; tick++) { w.state = "playing"; w.tick(.05); } };
    // Weather: it snows on Lutie Field, and a blizzard closes in around the player.
    const sky = w.atmosphere;
    if (!sky?.snow || !sky.table?.blizzard || sky.table.storm) throw Error("Lutie Field is not using the snow weather");
    if (sky.lights.length !== 3) throw Error("The star tree and wreaths should light up at night");
    sky.weather = "blizzard"; sky.cur = { ...sky.table.blizzard }; sky.weatherLeft = 1e9;
    run(1);
    const weather = { label: sky.label(), flakes: sky.flakes.length, whiteout: sky.whiteout?.alpha ?? 0 };
    if (!weather.flakes || weather.whiteout < .5) throw Error("The blizzard did not close in: " + JSON.stringify(weather));
    sky.weather = "clear"; sky.cur = { ...sky.table.clear }; sky.weatherLeft = 1e9;
    run(1);
    if (sky.whiteout.alpha > 0 || sky.flakes.length) throw Error("Clear weather still shows snow");
    // Ice: let go of the keys on the ice and the player keeps sliding; on snow they stop.
    const drift = (x, y) => {
      w.player.x = x; w.player.y = y; w.xmasSlide = null;
      w.keys.add("arrowright"); run(.5); w.keys.delete("arrowright");
      const from = w.player.x; run(.6);
      return Math.round(w.player.x - from);
    };
    const [ice] = window.__xmasIce;
    const sliding = { onIce: drift(ice.x - ice.r * .6, ice.y), onSnow: drift(w.script.start[0] * 32 - 200, w.script.start[1] * 32) };
    if (sliding.onIce < 40 || sliding.onSnow > 5) throw Error("Ice sliding is wrong: " + JSON.stringify(sliding));
    if ((w.xmasIce ?? []).length !== window.__xmasIce.length) throw Error("The ice patches are not drawn");
    [w.player.x, w.player.y] = w.walk.nearestWalkable(w.script.start[0] * 32, w.script.start[1] * 32);
    run(140);
    const mobs = w.enemies.filter(e => !e.dead && !e.def.boss);
    if (!mobs.length) throw Error("Snow Festival waves did not spawn");
    const strays = [...new Set(mobs.map(e => e.def.id))].filter(id => !natives.includes(id));
    if (strays.length) throw Error("Non-Lutie regulars spawned: " + strays);
    const giftsBefore = { ...t.Pt().materials };
    const seen = [];
    for (const id of order) {
      for (let guard = 0; guard < 2000 && !w.bosses.some(b => b.def.id === id); guard++) run(1);
      const boss = w.bosses.find(b => b.def.id === id);
      if (!boss) throw Error("Boss never appeared: " + id);
      const nearest = w.walk.nearestWalkable(boss.x, boss.y);
      if (Math.hypot(nearest[0] - boss.x, nearest[1] - boss.y) > 90) throw Error(id + " spawned off the map");
      seen.push({ id, at: Math.round(w.time), hp: boss.maxHp, name: boss.def.name });
      if (id === order.at(-1)) break;
      boss.hp = 0; w.killEnemy(boss);
    }
    const mvp = w.bosses.find(b => b.def.id === order.at(-1));
    w.renderWorld();
    const shot = { x: w.player.x, y: w.player.y };
    mvp.hp = 0; w.killEnemy(mvp);
    run(20);
    const kills = Object.fromEntries(w.killsBy);
    const runBalls = [...w.runBalls];
    t.settle(true);
    const giftsAfter = t.Pt().materials;
    const gifts = { christmas: (giftsAfter[12355] ?? 0) - (giftsBefore[12355] ?? 0), stormy: (giftsAfter[22685] ?? 0) - (giftsBefore[22685] ?? 0) };
    const after = t.st(c.id);
    t.close(); t.hideGameover();
    return { weather, sliding, map: w.map.name, mobKinds: [...new Set(mobs.map(e => e.def.id))], bosses: seen, kills, shot,
      mvpsDefeated: after.mvpsDefeated ?? [], zh: t.translate("Festival de la Nieve"), runBalls, gifts };
  }, { natives, order });

  // Every Christmas boss casts each of its skills and HP phases without errors.
  report.skills = await page.evaluate(async order => {
    const t = window.__roTest;
    t.close(); t.hideGameover();
    const c = t.make("swordsman", "xmas-skills");
    await t.start(c, undefined, { ...t.An, bank: 1 }, "xmas");
    const w = t.getWorld(); await w.world3d.whenReady(); w.god = true;
    const tick = () => { w.state = "playing"; w.tick(.05); for (const e of w.enemies) if (!e.dead && !e.def.boss) { e.hp = 0; w.killEnemy(e); } };
    const result = {};
    for (const id of order) {
      for (const b of w.bosses) if (!b.dead) { b.hp = 0; w.killEnemy(b); }
      for (let i = 0; i < 20; i++) tick();
      const [x, y] = w.walk.nearestWalkable(w.player.x + 120, w.player.y);
      const boss = w.spawnBoss(id, x, y);
      if (!boss) throw Error("Boss failed to spawn: " + id);
      for (let i = 0; i < 2; i++) tick();
      const brain = w.bossBrains.get(boss);
      if (!brain) throw Error("No boss brain for " + id);
      const casts = new Set(), names = brain.skills.map(skill => skill.name), phases = t.phases(w, id);
      const cast = brain.cast;
      brain.cast = function (game, index, target) { casts.add(index >= 0 ? names[index] : phases[-1 - index].name); return cast.call(this, game, index, target); };
      // Mobs are killed far away; only a present drops meat next to the player (who may pick it up at once).
      let presents = 0;
      const dropMeat = w.dropMeat;
      w.dropMeat = function (mx, my, ...rest) { if (Math.hypot(mx - (x - 120), my - y) < 420) presents++; return dropMeat.call(this, mx, my, ...rest); };
      w.xmasIceTemp = [];
      let slowed = false, iced = false;
      for (let i = 0; i < 20 * 240 && names.some(name => !casts.has(name)); i++) {
        boss.hp = boss.maxHp; w.player.x = x - 120; w.player.y = y; tick();
        slowed ||= w.buffValue("slow") > 0;
        iced ||= w.xmasIceTemp.length > 0;
      }
      // Let the last cast's warning resolve (the stomp's ice lands after it).
      for (let i = 0; i < 20 * 3; i++) {
        boss.hp = boss.maxHp; w.player.x = x - 120; w.player.y = y; tick();
        slowed ||= w.buffValue("slow") > 0;
        iced ||= w.xmasIceTemp.length > 0;
      }
      for (const phase of phases) {
        // Tier 4 bosses hold at half HP until their fury burst ends, as damage would leave them.
        if (phase.at < .5 && !boss.tierFury) {
          boss.hp = Math.floor(boss.maxHp / 2);
          for (let i = 0; i < 20 * 2; i++) { w.player.x = x - 120; w.player.y = y; tick(); }
          if (!boss.tierFury) throw Error(id + " never entered its tier 4 fury");
        }
        boss.hp = boss.maxHp * phase.at * .98;
        for (let i = 0; i < 20 * 20 && !casts.has(phase.name); i++) { w.player.x = x - 120; w.player.y = y; tick(); }
      }
      w.dropMeat = dropMeat;
      const missing = [...names, ...phases.map(phase => phase.name)].filter(name => !casts.has(name));
      if (missing.length) throw Error(`${id} never cast: ${missing}`);
      result[id] = { skills: names.length, phases: phases.length, iced, meat: presents, slowed };
    }
    if (!result.ice_titan.iced) throw Error("Frozen Stomp left no ice");
    if (result.antonio.meat < 1) throw Error("Antonio never dropped a real present");
    if (!result.knight_of_windstorm.slowed) throw Error("Storm Gust never slowed the player");
    t.close();
    return result;
  }, order);
  console.log("Snow Festival skills:", JSON.stringify(report.skills));
  // Five bosses (the duo counts once) give a Christmas Gift, Stormy Knight his own; settlement credits them.
  assert.deepEqual(report.runBalls.sort(), [3, 3, 3, 3, 3, 4]);
  assert.deepEqual(report.gifts, { christmas: 5, stormy: 1 });
  assert.deepEqual(report.bosses.map(boss => boss.id), order);
  // Opening gifts at Santa's: cosmetics from that gift's collection, duplicates become fragments.
  // A few opens may give one of that gift's boss cards instead (1% and 2%, docs/xmas-cards.md).
  report.gacha = await page.evaluate(async ballCards => {
    const t = window.__roTest, stash = t.Pt();
    t.Yo({ ...stash, materials: { ...stash.materials, 12355: 36, 22685: 18, 6098: 0, 12812: 0 } });
    const got = { 3: [], 4: [] };
    for (let i = 0; i < 4; i++) got[3].push(...t.festival.roll(3, 9).got);
    for (let i = 0; i < 2; i++) got[4].push(...t.festival.roll(4, 9).got);
    for (const ball of [3, 4]) {
      const pool = new Set(t.cosmeticsOf(ball));
      const strays = got[ball].filter(g => g.kind === "card" ? !ballCards[ball].includes(g.id) : g.kind !== "cosmetic" || !pool.has(g.id));
      if (strays.length) throw Error(`Gift ${ball} gave items outside its collection: ${JSON.stringify(strays)}`);
    }
    const m = t.Pt().materials, owned = t.owned();
    const dups = ball => got[ball].filter(g => g.dup).length;
    return { christmas: t.cosmeticsOf(3).length, stormy: t.cosmeticsOf(4).length, opened: [got[3].length, got[4].length],
      left: [m[12355], m[22685]], fragments: [m[6098], m[12812]], dups: [dups(3), dups(4)],
      owned: [t.cosmeticsOf(3).filter(id => owned.has(id)).length, t.cosmeticsOf(4).filter(id => owned.has(id)).length] };
  }, XMAS_BALL_CARDS);
  console.log("Snow Festival gacha:", JSON.stringify(report.gacha));
  assert.deepEqual([report.gacha.christmas, report.gacha.stormy], [15, 7]);
  assert.deepEqual(report.gacha.left, [0, 0]);
  assert.deepEqual(report.gacha.fragments, report.gacha.dups);
  // 36 opens of 15 cosmetics and 18 of 7 almost surely collect most of each (a miss is ~1e-4).
  assert.ok(report.gacha.owned[0] >= 10 && report.gacha.owned[1] >= 4, JSON.stringify(report.gacha.owned));
  // Santa's panel: the Festival Host's gacha for the two gifts, no incense; the Host's own panel is unchanged.
  report.panel = await page.evaluate(() => {
    const t = window.__roTest, q = selector => document.querySelector(selector);
    t.Yo({ ...t.Pt(), materials: { ...t.Pt().materials, 12355: 9, 22685: 2 } });
    t.xmasPanel("xmas-test");
    const santa = { balls: document.querySelectorAll("#fe-gacha .gc-ball").length,
      stockTab: q('#festival .tab-btn[data-fe="inc"]').textContent,
      incense: !q('#festival .tab-btn[data-fe="inc"]').classList.contains("hidden"),
      head: q("#festival .fe-head").textContent, xmas: q("#festival .festival-window").classList.contains("xmas") };
    q('#festival .tab-btn[data-fe="col"]').click();
    santa.collections = [...document.querySelectorAll("#fe-col .gc-col-head span")].map(e => e.textContent);
    q('#festival .tab-btn[data-fe="gacha"]').click();
    return santa;
  });
  await page.waitForTimeout(600);
  await page.screenshot({ path: fileURLToPath(new URL("xmas-santa-panel.png", results)) });
  await page.locator('#fe-gacha [data-open="3"][data-n="9"]').click();
  await page.waitForTimeout(4500);
  await page.screenshot({ path: fileURLToPath(new URL("xmas-santa-roll.png", results)) });
  report.panel.lantern = await page.evaluate(() => {
    const t = window.__roTest, q = selector => document.querySelector(selector);
    q("#fe-reveal").click(); q("#festival-close").click();
    t.openPanel(t.festival, () => {}, "gacha");
    const lantern = { balls: document.querySelectorAll("#fe-gacha .gc-ball").length,
      stockTab: q('#festival .tab-btn[data-fe="inc"]').textContent,
      incense: !q('#festival .tab-btn[data-fe="inc"]').classList.contains("hidden"),
      head: q("#festival .fe-head").textContent, xmas: q("#festival .festival-window").classList.contains("xmas") };
    q("#festival-close").click();
    return lantern;
  });
  console.log("Santa's panel:", JSON.stringify(report.panel));
  assert.equal(report.panel.balls, 3);
  assert.equal(report.panel.incense, true);
  assert.notEqual(report.panel.stockTab, report.panel.lantern.stockTab);
  assert.ok(report.panel.xmas && !report.panel.lantern.xmas);
  assert.equal(report.panel.collections.length, 3);
  assert.equal(report.panel.lantern.balls, 3);
  assert.equal(report.panel.lantern.incense, true);
  assert.notEqual(report.panel.lantern.head, report.panel.head);
  // A hung wish stocking brings Garm after Stormy Knight: ritual, aurora, skills, phases, blindness and his fang.
  report.garm = await page.evaluate(async () => {
    const t = window.__roTest;
    t.close(); t.hideGameover();
    const c = t.make("swordsman", "xmas-garm");
    t.Yo({ ...t.Pt(), materials: { ...t.Pt().materials, 6098: 20, 7219: 0, 7036: 0 } });
    t.xmasControls.craft(3, 1);
    if (t.Pt().materials[7219] !== 1 || t.Pt().materials[6098] !== 0) throw Error("Crafting a stocking went wrong");
    t.xmasControls.light(true);
    const random = Math.random;
    Math.random = () => .3; // over the base 20%: only the stocking (always) brings Garm
    try { await t.start(c, undefined, { ...t.An, bank: 1 }, "xmas"); } finally { Math.random = random; }
    const w = t.getWorld(); await w.world3d.whenReady(); w.god = true;
    if (w.rareId !== "garm") throw Error("The stocking did not bring Garm");
    if ((t.Pt().materials[7219] ?? 0) !== 0 || t.xmasControls.lit() !== true) throw Error("The stocking was not used");
    const tick = () => { w.state = "playing"; w.tick(.05); for (const e of w.enemies) if (!e.dead && !e.def.boss && e.def.id !== "garm_pup") { e.hp = 0; w.killEnemy(e); } };
    const run = secs => { for (let i = 0; i < secs * 20; i++) tick(); };
    let knight = null;
    for (let guard = 0; guard < 1200 && !knight; guard++) {
      run(1);
      for (const b of w.bosses) if (!b.dead && b.def.id !== "knight_of_windstorm") { b.hp = 0; w.killEnemy(b); }
      knight = w.bosses.find(b => !b.dead && b.def.id === "knight_of_windstorm");
    }
    if (!knight) throw Error("Stormy Knight never came");
    knight.hp = 0; w.killEnemy(knight);
    let garm = null, omen = 0;
    for (let guard = 0; guard < 20 * 30 && !garm; guard++) { tick(); omen = Math.max(omen, w.atmosphere.omen); garm = w.bosses.find(b => !b.dead && b.def.id === "garm"); }
    if (!garm) throw Error("Garm never rose");
    if (omen < .5 || !w.atmosphere.omenTint) throw Error("No aurora during the ritual");
    const brain = w.bossBrains.get(garm), names = brain.skills.map(skill => skill.name), phases = t.phases(w, "garm"), casts = new Set();
    const cast = brain.cast;
    brain.cast = function (game, index, target) { casts.add(index >= 0 ? names[index] : phases[-1 - index].name); return cast.call(this, game, index, target); };
    let iced = false, blind = false, pups = 0;
    const [x, y] = [garm.x, garm.y];
    for (let i = 0; i < 20 * 300 && names.some(name => !casts.has(name)); i++) {
      garm.hp = garm.maxHp; w.player.x = x - 120; w.player.y = y; w.xmasIceTemp = w.xmasIceTemp ?? []; tick();
      iced ||= (w.xmasIceTemp ?? []).length > 0; blind ||= w.atmosphere.blind === true;
      pups = Math.max(pups, w.enemies.filter(e => !e.dead && e.def.id === "garm_pup").length);
    }
    for (let i = 0; i < 20 * 3; i++) { garm.hp = garm.maxHp; tick(); iced ||= (w.xmasIceTemp ?? []).length > 0; blind ||= w.atmosphere.blind === true; }
    for (const phase of phases) {
      // Tier 4: Garm holds at half HP until his fury burst ends.
      if (phase.at < .5 && !garm.tierFury) {
        garm.hp = Math.floor(garm.maxHp / 2);
        for (let i = 0; i < 20 * 2; i++) { w.player.x = x - 120; w.player.y = y; tick(); }
        if (!garm.tierFury) throw Error("Garm never entered his tier 4 fury");
      }
      garm.hp = garm.maxHp * phase.at * .98;
      for (let i = 0; i < 20 * 20 && !casts.has(phase.name); i++) { w.player.x = x - 120; w.player.y = y; tick(); }
    }
    const missing = [...names, ...phases.map(phase => phase.name)].filter(name => !casts.has(name));
    if (missing.length) throw Error("Garm never cast: " + missing);
    // Snow blindness lifts at once beside a lit light.
    w.xmasBlindUntil = w.time + 60;
    tick();
    const stillBlind = w.atmosphere.blind;
    const [light] = w.atmosphere.lights;
    [w.player.x, w.player.y] = w.walk.nearestWalkable(light.x, light.y + 80);
    tick();
    const cleared = !w.atmosphere.blind && !(w.xmasBlindUntil > w.time);
    const before = t.Pt().materials[7036] ?? 0;
    // Garm's own egg (1% in real runs) is collected here so settlement can hatch Garm Baby.
    w.collect({ kind: "egg", ref: 9150, quality: 0 }, undefined, true);
    garm.hp = 0; w.killEnemy(garm);
    const balls = [...w.runBalls];
    t.settle(true);
    const fangs = (t.Pt().materials[7036] ?? 0) - before;
    t.close(); t.hideGameover(); t.xmasControls.light(false);
    const hatched = t.petSave().pets.garm ?? null;
    return { skills: names.length, phases: phases.length, iced, blind, pups, stillBlind, cleared, balls, fangs, weather: w.atmosphere.weather, hatched };
  });
  // Garm Baby follows a character into the next run with the native Garm Baby sprite.
  report.garmBaby = await page.evaluate(async () => {
    const t = window.__roTest;
    const pet = t.petTable().garm;
    const c = t.make("swordsman", "xmas-garm-baby");
    t.io({ ...t.st(c.id), pet: "garm" });
    await t.start(t.st(c.id), undefined, { ...t.An, bank: 1 }, "xmas");
    const w = t.getWorld(); await w.world3d.whenReady();
    for (let i = 0; i < 20; i++) { w.state = "playing"; w.tick(.05); }
    const sprite = w.pet?.sprite, texture = sprite?.texture;
    const result = { egg: pet?.egg, eggPet: t.petEggs()[9150], petName: t.petName("garm"), scale: sprite?.scale.x,
      frame: texture ? [texture.width, texture.height] : null, follows: !!w.pet && Math.hypot(w.pet.x - w.player.x, w.pet.y - w.player.y) < 160 };
    t.close(); t.hideGameover();
    return result;
  });
  console.log("Garm Baby:", JSON.stringify(report.garmBaby));
  assert.ok(report.garm.hatched && report.garm.hatched.intimacy === 250, JSON.stringify(report.garm.hatched));
  assert.equal(report.garmBaby.egg, 9150);
  assert.equal(report.garmBaby.eggPet, "garm");
  assert.equal(report.garmBaby.petName, "卡崙寶寶");
  assert.equal(report.garmBaby.scale, .8);
  assert.ok(report.garmBaby.frame && report.garmBaby.frame[1] > 40, JSON.stringify(report.garmBaby));
  assert.ok(report.garmBaby.follows, JSON.stringify(report.garmBaby));
  console.log("Garm:", JSON.stringify(report.garm));
  assert.ok(report.garm.iced && report.garm.blind && report.garm.pups > 0, JSON.stringify(report.garm));
  assert.ok(report.garm.stillBlind && report.garm.cleared, JSON.stringify(report.garm));
  assert.ok(report.garm.balls.includes(5));
  assert.equal(report.garm.fangs, 1);
  assert.ok(report.mvpsDefeated.includes("knight_of_windstorm"), JSON.stringify(report.mvpsDefeated));
  for (const id of order) assert.ok(report.kills[id] >= 1, id);
  assert.deepEqual(errors, []);
  await writeFile(new URL("standalone-xmas-browser.json", results), JSON.stringify(report, null, 2));
  console.log("Snow Festival:", JSON.stringify(report));
} finally {
  await browser?.close(); server.kill("SIGTERM");
}
