// Ant Hell and the compatibility path for saved local battles: the special
// dungeon lists it, it plays on the native anthell02 with its BGM, and Maya lays
// eggs that hatch and enrages into the client's ill_maya sprite.
// node tests/ant-hell-browser.mjs  (set RO_ANT_HELL_BANNER=1 to also capture the banner art)
import { spawn } from "node:child_process";
import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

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

// Test-only handles, appended to the served bundle in this isolated browser.
const hook = `
window.__antTest={st,io,OI,II,_e,An,Xe,Bc,kt,settle:Pc,
 mayaBonuses(intimacy){
  const stats={armor:0,maxHpPct:0,regen:0};
  for(const bonus of F5("maya",{pets:{maya:{intimacy}}}))bonus.apply(stats,1);
  return stats;
 },
 showPets(){cl();ve("gameover");LG("ant-test",{onBack(){}});},
 make(job,id='ant-test'){const c={...OI(job),id,name:'測試角色',slot:0,job,look:{gender:'m',hair:1,hairColor:0,cloth:0},
  record:II(),createdAt:Date.now(),level:50,jobLevel:50};if((_e(job).rank??1)===2)c.promotion=job;io(c);return st(id);},
 app:Es,scene:()=>re,getWorld:()=>W,close:cl,start:Zi,stage:id=>pt[id],We,translate:d,
 hideSplash:()=>Gt.hide(),openSpecialDungeons,skills:id=>Ec[id],phases:id=>QF[id]
};`;

const chrome = process.env.CHROME_PATH ?? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const banner = process.env.RO_ANT_HELL_BANNER === "1";
let browser;
try {
  browser = await chromium.launch({ ...(existsSync(chrome) ? { executablePath: chrome } : {}), headless: true, args: ["--enable-unsafe-swiftshader"] });
  const context = await browser.newContext({ viewport: banner ? { width: 1376, height: 768 } : { width: 1280, height: 900 }, serviceWorkers: "block" });
  const page = await context.newPage();
  await page.addInitScript(() => localStorage.setItem("ro-survivors:settings", JSON.stringify({ lang: "zh-TW", muted: true })));
  await page.route("https://**", route => route.abort());
  const errors = [];
  page.on("pageerror", error => { errors.push(error.message); console.error("Page error:", error.message); });
  const main = await readFile(new URL("../ro-survivors-frontend-2026-12-02/build/main-B5fPZH1M.js", import.meta.url), "utf8");
  // Force only the egg roll in this test response, leaving all other RNG alone.
  const eggRoll = "ge()<un(!!e.def.boss)*c";
  assert.equal(main.split(eggRoll).length, 2);
  await page.route("**/build/main-B5fPZH1M.js", route => route.fulfill({
    contentType: "text/javascript", body: main.replace(eggRoll, "0<un(!!e.def.boss)*c") + hook,
  }));
  await page.goto(url, { waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => window.__antTest && !document.querySelector("#sp-play").disabled, undefined, { timeout: 120000 });
  await page.evaluate(() => { window.__antTest.app.ticker.stop(); window.__antTest.hideSplash(); });

  const definition = await page.evaluate(() => {
    const t = window.__antTest, stage = t.stage("ant_nest");
    if (stage?.map !== "anthell02" || stage.bgm !== "ant_hell") throw Error("Ant Nest stage definition is incomplete");
    if (stage.bosses.map(b => b.id).join() !== "maya") throw Error("Maya is not the Ant Nest boss");
    // Ant Hell is not an expedition stage, and Maya stays out of the Ms008 all-bosses arena.
    if (t.We.some(s => s.id === "ant_nest")) throw Error("Ant Nest leaked into the expedition list");
    if (t.stage("mvp_arena").bosses.some(b => b.id === "maya")) throw Error("Maya joined the Ms008 arena");
    if (t.Xe.maya.boss !== "mvp" || t.Xe.maya.phaseSprite !== "maya_enraged") throw Error("Maya definition is incomplete");
    const skills = t.skills("maya").map(s => s.name), phases = t.phases("maya").map(p => p.at);
    if (skills.length !== 6 || phases.join() !== "0.66,0.33") throw Error("Maya skills or phases: " + JSON.stringify({ skills, phases }));
    return { skills, phases, name: t.translate("Maya"), stageName: t.translate("Nido de hormigas") };
  });
  console.log("Definition:", JSON.stringify(definition));

  // From the offline plaza Ant Hell points to the South Gate. Ms008 stays playable.
  const panel = await page.evaluate(async () => {
    const t = window.__antTest, c = t.make("knight");
    t.openSpecialDungeons(c.id);
    const cards = [...document.querySelectorAll("#sd-list .stg-card")].map(b => b.dataset.stage);
    document.querySelector('#sd-list .stg-card[data-stage="ant_nest"]').click();
    const title = document.querySelector("#sd-detail .stg-banner-text b").textContent;
    if (!document.querySelector("#sd-detail").textContent.includes("蟻后寵物蛋")) throw Error("Missing pet egg hint");
    const mobs = [...document.querySelectorAll("#sd-detail [data-mob]")].map(b => b.dataset.mob);
    document.querySelector("#sd-go").click();
    await new Promise(resolve => setTimeout(resolve, 50));
    const blocked = document.querySelector("#sd-go").disabled && !document.querySelector("#npc-text .diff")
      && document.querySelector("#sd-detail").textContent.includes("南門") && !t.getWorld();
    document.querySelector('#sd-list .stg-card[data-stage="mvp_arena"]').click();
    const back = !document.querySelector("#sd-go").disabled;
    document.querySelector("#sd-close").click();
    return { cards, title, mobs, blocked, back };
  });
  assert.equal(panel.title, "副本王：蟻后");
  assert.equal(panel.cards.join(), "mvp_arena,shared_boss,ant_nest,goblin_defense,abyss_03", "the Dark Lord raid stays hidden");
  assert.ok(panel.blocked && panel.back && panel.mobs.includes("maya"), JSON.stringify(panel));
  console.log("Panel:", JSON.stringify(panel));

  // The full prize row (icon and name) shares the expedition tooltip.
  await page.evaluate(() => window.__antTest.openSpecialDungeons("ant-test"));
  const detailTip = page.locator(".tooltip.item-tip");
  const prize = id => page.locator(`#sd-detail [data-prize="${id}"]`);
  await page.locator("#sd-detail .sd-prize [data-card]").hover();
  await detailTip.waitFor({state:"visible"});
  assert.match(await detailTip.innerText(), /巴風特卡片.*獎品/);
  await page.locator('#sd-list [data-stage="ant_nest"]').click();
  await detailTip.waitFor({state:"hidden"});
  for (const [id, name, effect] of [
    [9149, "蟻后寵物蛋", /孵化時.*\+1\.5 護甲.*忠誠時.*最大 HP \+8%.*\+8 HP\/秒/s],
    [2234, "后冠", /聖物.*Tier 4.*冷卻縮減.*爆擊/s],
    [2235, "王冠", /聖物.*Tier 4.*\+4 INT/s],
    [2615, "防禦戒指", /聖物.*Tier 4.*護甲.*受到傷害/s],
    [4146, "蟻后卡片", /盾牌.*10%.*魔法反擊/s],
  ]) {
    await prize(id).locator("img").hover();
    await detailTip.waitFor({state:"visible"});
    assert.equal(await detailTip.locator("b").first().textContent(), name);
    assert.match(await detailTip.innerText(), effect);
  }
  const egg = await prize(9149).boundingBox();
  await prize(9149).hover({position:{x:egg.width / 2, y:egg.height - 4}});
  assert.equal(await detailTip.locator("b").first().textContent(), "蟻后寵物蛋");
  await page.locator("#sd-detail [data-mob=maya]").hover();
  await detailTip.waitFor({state:"hidden"});
  await page.locator("#skill-tip").waitFor({state:"visible"});
  await prize(4146).focus();
  await page.locator("#skill-tip").waitFor({state:"hidden"});
  await detailTip.waitFor({state:"visible"});
  await page.locator("#sd-close").click();
  await detailTip.waitFor({state:"hidden"});

  // Exercise the local battle used by existing saves, including its original egg roll.
  const fight = await page.evaluate(async () => {
    const t = window.__antTest, c = t.make("knight");
    await t.start(c, undefined, { ...t.An, bank: 1 }, "ant_nest");
    const w = t.getWorld(); await w.world3d.whenReady(); w.god = true;
    if (w.map.name !== "anthell02" || !w.walk) throw Error("Ant Hell map did not load");
    for (const id of ["maya", "maya_enraged", "andre", "soldier_andre", "ant_egg", "giearth", "vitata"])
      if (!t.scene().sheets.get(id)) throw Error(id + " sprite was not preloaded");
    for (let tick = 0; tick < 400; tick++) { w.state = "playing"; w.tick(.05); }
    const ants = [...new Set(w.enemies.filter(e => !e.dead && !e.def.boss).map(e => e.def.id))];
    if (!ants.some(id => ["andre", "piere", "deniro"].includes(id))) throw Error("Ant Hell waves did not spawn ants");
    const [x, y] = w.walk.nearestWalkable(w.player.x + 120, w.player.y + 120);
    const maya = w.spawnBoss("maya", x, y);
    if (!maya) throw Error("Maya failed to spawn");
    const eggSkill = t.skills("maya").find(s => s.name === "Puesta de huevos");
    const fullHp = eggSkill.can(w, maya);
    // Phase two: she lays eggs at once; unbroken eggs hatch into Soldier Andre.
    for (const e of w.enemies) if (!e.def.boss && !e.dead) e.setState("dead");
    maya.hp = maya.maxHp * .6;
    for (let tick = 0; tick < 40; tick++) { w.state = "playing"; w.tick(.05); }
    const eggs = w.enemies.filter(e => !e.dead && e.def.id === "ant_egg");
    const soldiersBefore = w.enemies.filter(e => !e.dead && e.def.id === "soldier_andre").length;
    if (eggs.length < 1) throw Error("Maya laid no eggs at 60% HP");
    w.killEnemy(eggs[0]);
    for (let tick = 0; tick < 200; tick++) { w.state = "playing"; w.tick(.05); }
    const hatched = w.enemies.filter(e => !e.dead && e.def.id === "soldier_andre").length - soldiersBefore;
    const eggsLeft = w.enemies.filter(e => !e.dead && e.def.id === "ant_egg" && eggs.includes(e)).length;
    // Phase three: the darker queen, 30% stronger and faster.
    const damage = maya.damage, speed = maya.speedMult;
    maya.hp = maya.maxHp * .3;
    // Phases wait while she is underground (her burrow attack hides her for about 3 s).
    for (let tick = 0; tick < 200 && maya.sprite.sheet !== t.scene().sheets.get("maya_enraged"); tick++) { w.state = "playing"; w.tick(.05); }
    const enraged = { sheet: maya.sprite.sheet === t.scene().sheets.get("maya_enraged"), damage: maya.damage / damage, speed: maya.speedMult / speed };
    if (!enraged.sheet || Math.abs(enraged.damage - 1.3) > .01 || Math.abs(enraged.speed - 1.3) > .01) throw Error("Maya did not enrage: " + JSON.stringify(enraged));
    for (let tick = 0; tick < 400; tick++) { w.state = "playing"; w.tick(.05); }
    if (!Number.isFinite(maya.x) || maya.dead) throw Error("Maya broke during her enraged phase");
    return { ants, eggs: eggs.length, hatched, eggsLeft, eggSkillAtFullHp: fullHp, enraged, bgm: w.script.bgm };
  });
  if (fight.eggSkillAtFullHp) throw Error("Egg laying was available before phase two");
  if (fight.hatched < fight.eggs - 1 || fight.eggsLeft) throw Error("Eggs did not hatch: " + JSON.stringify(fight));
  console.log("Fight:", JSON.stringify(fight));

  if (banner) {
    await page.evaluate(async () => {
      const t = window.__antTest, w = t.getWorld();
      for (const e of w.enemies) if (!e.def.boss) e.setState("dead");
      const [x, y] = w.walk.nearestWalkable(w.player.x + 60, w.player.y - 40);
      w.spawnBoss("maya", x, y);
      for (let tick = 0; tick < 20; tick++) { w.state = "playing"; w.tick(.05); }
      for (const id of ["hud", "top-hud", "skills-bar"]) document.getElementById(id)?.classList.add("hidden");
      t.app.ticker.start();
    });
    await page.waitForTimeout(1500);
    await page.screenshot({ path: fileURLToPath(new URL("ant_hell_banner.png", results)) });
  }
  await page.screenshot({ path: fileURLToPath(new URL("ant_hell.png", results)) });
  if (!banner) {
    const pet = await page.evaluate(() => {
      const t = window.__antTest, w = t.getWorld(), queen = w.bosses.find(b => b.def.id === "maya");
      if (w.pickups.some(p => p.kind === "egg")) throw Error("An ant mob dropped a pet egg");
      queen.hp = 0;
      w.killEnemy(queen);
      const egg = w.pickups.find(p => !p.dead && p.kind === "egg");
      if (!egg || t.kt(egg.ref) !== "蟻后寵物蛋") throw Error("Missing or mislabelled Maya egg");
      w.collect(egg, undefined, true);
      egg.dead = true;
      if (t.Bc().pets.maya || !w.runEggs.includes(egg.ref)) throw Error("Wrong hatch timing");
      t.settle(true);
      t.showPets();
      return t.Bc().pets.maya;
    });
    assert.equal(pet.intimacy, 250);
    assert.deepEqual(await page.evaluate(() => [250, 750, 910].map(window.__antTest.mayaBonuses)), [
      { armor: 1.5, maxHpPct: .04, regen: 4 },
      { armor: 2.25, maxHpPct: .06, regen: 6 },
      { armor: 3, maxHpPct: .08, regen: 8 },
    ]);
    await page.locator('#charpanel [data-tab="pets"]').click();
    await page.locator('#cp-pets [data-pet="maya"]').click();
    const detail = page.locator("#cp-pet-detail");
    assert.equal(await detail.locator(".eq-info > span.muted").innerText(), "螞蟻地獄 · 蟻后討伐參與獎");
    assert.match(await detail.innerText(), /忠誠時.*\+3 護甲.*最大 HP \+8%.*\+8 HP\/秒/s);
    await detail.locator("[data-pet-use]").click();
    await page.waitForFunction(() => document.querySelector("#cp-pet-detail .pet-portrait img")?.naturalWidth > 1);
    await detail.screenshot({ path: fileURLToPath(new URL("maya-pet.png", results)) });
    await page.locator("#cp-back").click();
    const follower = await page.evaluate(async () => {
      const t = window.__antTest, c = t.st("ant-test");
      if (c.pet !== "maya") throw Error("Maya was not equipped");
      await t.start(c, undefined, { ...t.An, bank: 1 }, "prontera");
      const w = t.getWorld();
      await w.world3d.whenReady();
      for (let tick = 0; tick < 32; tick++) { w.state = "playing"; w.tick(.05); }
      const p = w.pet, sheet = t.scene().sheetInfo("maya_pet");
      if (!sheet?.loaded || p.sprite.sheet !== sheet || !p.sprite.visible) throw Error("Maya pet sprite failed to load");
      const start = p.x, gap = w.player.x - p.x;
      if (gap < 55 || p.moving) throw Error("Maya crowds the player at spawn");
      p.update(.05, start + 100, p.y);
      if (!p.moving || p.x <= start) throw Error("Maya did not follow");
      for (let i = 0; i < 20; i++) p.update(.05, start + 100, p.y);
      if (p.moving || start + 100 - p.x < 50) throw Error("Maya did not stop clear of the player");
      p.update(.05, start + 800, p.y);
      if (Math.abs(start + 800 - p.x - gap) > .01) throw Error("Maya lost her spacing after a warp");
      return { greeting: w.petTalk.text.text, scale: p.sprite.scale.x, owned: w.noEgg.has("maya") };
    });
    assert.deepEqual(follower, { greeting: "跟緊本后，別踩到蛋！", scale: .60, owned: true });
    console.log("Maya pet:", JSON.stringify(follower));
  }
  if (errors.length) throw Error("Page errors: " + errors.join(" | "));
  console.log("Ant Hell: OK");
} finally {
  await browser?.close();
  server.kill();
}
