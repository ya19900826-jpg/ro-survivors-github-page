import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import { verifyAbyssCards } from "./abyss-cards-browser.mjs";

// ABYSS_PREVIEW=1 also rewrites assets/stages/abyss_03.jpg from the native map.
const root = new URL("../", import.meta.url);
const output = fileURLToPath(new URL("test-results/abyss/", root));
const preview = fileURLToPath(new URL("ro-survivors-frontend-2026-12-02/assets/stages/abyss_03.jpg", root));
await mkdir(output, { recursive: true });
const server = spawn("python3", ["serve_local.py", "--no-browser", "--port", "0"], { cwd: fileURLToPath(root) });
let browser;
try {
  const url = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(Error("Game server startup timeout")), 15000);
    server.stdout.on("data", bytes => {
      const match = String(bytes).match(/http:\/\/127\.0\.0\.1:\d+\//);
      if (match) { clearTimeout(timer); resolve(match[0]); }
    });
    server.once("error", reject);
  });
  const chrome = process.env.CHROME_PATH ?? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
  browser = await chromium.launch({
    ...(existsSync(chrome) ? { executablePath: chrome } : {}), args: ["--enable-unsafe-swiftshader"],
  });
  const page = await browser.newPage({ locale: "zh-TW", viewport: { width: 1280, height: 900 }, serviceWorkers: "block" });
  page.setDefaultTimeout(15000);
  const errors = [];
  page.on("pageerror", error => { errors.push(error.message); console.error(error); });
  page.on("response", r => { if (r.status() >= 400 && r.url().includes("/assets/")) errors.push(r.url()); });
  const source = await readFile(new URL("ro-survivors-frontend-2026-12-02/build/main-B5fPZH1M.js", root), "utf8");
  await page.route("**/build/main-B5fPZH1M.js", route => route.fulfill({
    contentType: "text/javascript", body: source
      .replace("o&&ge()<u&&", "o&&(window.abyss.cardRoll??ge())<u&&")
      .replace("abyssCardCounter(this,t,ge)", "abyssCardCounter(this,t,()=>window.abyss.luck??ge())")
      .replace("abyssMagicWard(this,ge)", "abyssMagicWard(this,()=>window.abyss.luck??ge())") + `
      window.abyss = {
        jt, sK, Ca, An, Zt, wn, Wl, vb, Lh, ig, yg, jr, we, close: ve,
        Sh, itemName: kt, extraSkills: S1,
        openSpecialDungeons, K1, ry, expeditionStageRequirements, kI, Ah, td, We, Ff, EG, st, io, II, OI, YG, PARTY_STAGES, qi, Ae, d, cl, Ec, hide: () => Gt.hide(), world: () => W,
        async enter(raidTank = true) {
          await Zi(st("lake"), undefined, { ...An, raidTank, hp: 3 }, ABYSS_ID);
          await W.world3d.whenReady();
          W.god = true;
          W.difficulty.bank = 1;
          W.events.onDrop = () => { W.state = "playing"; };
          W.walk.updateFlow(W.player.x, W.player.y);
          return W;
        },
        // Departs like the panel's button, with the level and speed picked there.
        async depart() {
          await new Promise((resolve, reject) => K1(st("lake"), ABYSS_ID, (...args) => Zi(...args).then(resolve, reject)));
          await W.world3d.whenReady();
          W.god = true;
          W.events.onDrop = () => { W.state = "playing"; };
          return W;
        },
      };
    `,
  }));
  await page.goto(url);
  await page.waitForFunction(() => window.abyss && !document.querySelector("#sp-play")?.disabled, null, { timeout: 90000 });
  const menu = await page.evaluate(() => {
    const t = window.abyss;
    t.hide();
    const hero = { ...t.OI("knight"), id: "lake", name: "深淵測試", slot: 0, job: "knight", level: 76, jobLevel: 76,
      promotion: "knight", advancedJob: "lord_knight", glastRescued: true, look: { gender: "m", hair: 1, hairColor: 0, cloth: 0 },
      record: t.II(), createdAt: Date.now(), stagesCleared: ["biolab_story"], mvpsDefeated: ["dark_illusion"] };
    t.io(hero);
    const index = t.We.findIndex(s => s.id === "abyss_03"), stage = t.We[index];
    const fresh = { ...hero, level: 1, jobLevel: 1, promotion: undefined, advancedJob: undefined, stagesCleared: [], mvpsDefeated: [] };
    const gate = t.expeditionStageRequirements(fresh, index, 0);
    const captain = t.Ff(fresh, 0).map(i => t.We[i].id);
    for (const id of [...stage.monsters, ...stage.minis.map(m => m.id), stage.mvp.id]) {
      if (!t.qi[id]?.length || t.qi[id].some(drop => !t.Ae[drop.id])) throw Error("Missing gear for " + id);
    }
    t.EG(t.st("lake"), () => {});
    const listed = [...document.querySelectorAll("#stg-list [data-i]")].map(card => t.We[card.dataset.i].id);
    document.querySelector("#stg-close").click();
    t.launched = [];
    t.openSpecialDungeons("lake", (id, stage) => t.launched.push(stage));
    document.querySelector('#sd-list [data-stage="abyss_03"]').click();
    return { open: gate.unlocked && !gate.needMvp, captain, listed: listed.includes("abyss_03"), prison: listed.includes("gl_prison1"), name: stage.name,
      party: t.PARTY_STAGES.includes(stage.id), detail: document.querySelector("#sd-detail").textContent };
  });
  // Anyone may enter, and the captain never counts the raid among the open stages.
  assert.equal(menu.open, true);
  assert.deepEqual(menu.captain, ["prontera"]);
  assert.deepEqual([menu.listed, menu.prison, menu.party], [false, true, false], "a large expedition, not a regular one");
  assert.equal(menu.name, "深淵湖地下洞穴");
  for (const text of ["T4 · Lv 76–80", "俄希托斯1 樓", "三頭龍2 樓", "迪塔勒泰晤勒斯3 樓 · MVP", "五人強度", "會掉寶", "坦克姿態"]) {
    assert.ok(menu.detail.includes(text), text + " in " + menu.detail);
  }
  await page.waitForFunction(() => document.querySelectorAll("#sd-detail .stg-boss-face img").length === 3);
  await page.locator('#sd-list [data-stage="abyss_03"]').scrollIntoViewIfNeeded();
  await page.screenshot({ path: output + "picker.png", animations: "disabled" });
  await page.locator('#sd-detail [data-gear]').first().hover();
  await page.locator("#skill-tip:not(.hidden), #item-tip:not(.hidden), .tip-item").first().waitFor();
  for (const text of ["艾斯恩魔女", "640", "🔒"]) assert.equal(menu.detail.includes(text), false, "no requirement: " + text);
  assert.equal(await page.locator("#sd-go").isDisabled(), false, "a hero without gear can depart");
  // The tooltip lists the HP of each level. The runs below must agree.
  await page.locator('#sd-detail [data-mob="detale"]').hover();
  const listed = (await page.locator(".st-boss-hp span").allTextContents()).slice(1);
  assert.deepEqual(listed.map(text => text.slice(0, 2)), ["簡單", "標準", "困難"]);
  const levelHp = listed.map(text => Number(text.replace(/\D/g, ""))), listedHp = levelHp[1];
  const picked = () => page.locator("#sd-detail .diff-bank .active").allTextContents();
  assert.deepEqual(await picked(), ["標準", "x1"]);
  await page.locator("#sd-go").click();
  assert.deepEqual(await page.evaluate(() => window.abyss.launched), ["abyss_03"]);

  const start = await page.evaluate(async () => {
    const w = await window.abyss.enter();
    return [w.map.name, w.itemTier(), w.itemLevel(), w.charExp.jobCap, w.spawnable(w.player.x, w.player.y), w.difficulty.hp, w.raid.tank];
  });
  assert.deepEqual(start, ["abyss_lake", 4, 80, 100, true, 1, true]);
  await page.waitForFunction(() => window.abyss.world().time > .4);
  assert.equal(await page.locator("#minimap-name").textContent(), "深淵湖地下洞穴 1 樓");
  await page.screenshot({ path: output + "lake.png" });
  if (process.env.ABYSS_PREVIEW) {
    // A scenery view of the yard and its north cells, without the HUD or the hero.
    await page.evaluate(() => {
      const w = window.abyss.world();
      w.state = "paused";
      for (const mob of w.enemies) w.forceKill?.(mob);
      w.player.view.visible = false;
      document.body.classList.add("abyss-preview");
      const style = document.createElement("style");
      // Only the 3D map canvas stays visible: no HUD, hero, monsters or effects.
      style.textContent = "body.abyss-preview * { visibility: hidden !important; }" +
        "body.abyss-preview #stage, body.abyss-preview #stage canvas { visibility: visible !important; }";
      document.head.append(style);
      w.player.y -= 520;
      w.renderWorld();
    });
    await page.waitForTimeout(800);
    await page.screenshot({ path: preview, type: "jpeg", quality: 88, clip: { x: 0, y: 160, width: 1280, height: 500 } });
    await page.evaluate(() => {
      const w = window.abyss.world();
      w.player.y += 520;
      w.player.view.visible = true;
      document.body.classList.remove("abyss-preview");
      w.state = "playing";
    });
  }

  // A crowd by the first boss: every resident is on screen at some point.
  const crowd = await page.evaluate(() => {
    const w = window.abyss.world();
    while (w.time < 170) w.tick(.05);
    w.state = "paused";
    w.renderWorld();
    return w.enemies.length;
  });
  assert.ok(crowd > 40, "crowd of " + crowd);
  await page.waitForTimeout(300);
  await page.screenshot({ path: output + "crowd.png" });
  await page.evaluate(() => { window.abyss.world().state = "playing"; });

  const floors = [];
  for (let floor = 0; floor < 3; floor++) {
    floors.push(await page.evaluate(floor => {
      const w = window.abyss.world(), raid = w.raid, seen = new Set(), area = w.script.areas[floor], { cell } = raid.effects;
      const inside = ({ x, y }) => x / cell >= area.x0 && x / cell < area.x1 && y / cell >= area.y0 && y / cell < area.y1;
      let eggs = 0;
      function advance(until) {
        for (let i = 0; raid.state.time < until; i++) {
          if (w.state !== "playing") throw Error("Battle stopped at " + w.time + " " + w.state);
          if (raid.state.shield) raid.state.shield = 1;
          w.tick(.05);
          eggs = Math.max(eggs, w.enemies.filter(mob => !mob.dead && mob.def.id === "dragon_egg").length);
          if (i % 50 === 0) for (const mob of w.enemies) {
            if (mob.dead || mob.removed) continue;
            if (!w.spawnable(mob.x, mob.y) || !inside(mob)) throw Error(mob.def.id + " left the floor");
            if (!mob.def.boss) seen.add(mob.def.id);
          }
        }
      }
      if (raid.state.floor !== floor || !inside(w.player) || !w.spawnable(w.player.x, w.player.y)) throw Error("Not on floor " + floor);
      const at = raid.state.floorAt;
      advance(at + 60);
      const mob = w.enemies.find(mob => !mob.dead && mob.def.id === "ferus");
      const alive = w.enemies.filter(mob => !mob.dead).length;
      advance(at + 179.8);
      if (w.bosses.length) throw Error("Early boss");
      const countdown = w.secsToTimeUp();
      advance(at + 180.3);
      const boss = w.bosses[0];
      if (!boss || !w.spawnable(boss.x, boss.y)) throw Error("Unreachable boss on floor " + floor);
      const result = { boss: boss.def.id, hp: boss.maxHp, damage: boss.damage, scale: boss.def.scale, left: Math.round(w.secsToTimeUp()),
        countdown: countdown < 1.5, ferus: mob?.maxHp, alive, monsters: [...seen].sort(), eggs };
      advance(raid.state.time + 1.5);
      return result;
    }, floor));
    await page.waitForTimeout(400);
    await page.screenshot({ path: output + "boss-" + (floor + 1) + ".png" });
    if (floor === 2) break;
    const next = await page.evaluate(() => {
      const w = window.abyss.world(), { raid } = w, boss = w.bosses[0], before = w.runLoot.length + w.runCards.length + w.runJewels.length;
      const hit = amount => w.damageEnemy(boss, amount, { src: "bash", final: true, bossTaken: true });
      // The tank stance keeps 80% of each hit. The shield takes it before the HP.
      raid.state.barrier = raid.state.time;
      raid.state.stun = 0;
      w.tick(.05);
      const shield = raid.state.shield, hp = boss.hp;
      hit(1000);
      const absorbed = [shield / boss.maxHp, shield - raid.state.shield, hp - boss.hp];
      hit(shield * 2);
      const stunned = raid.state.stun > raid.state.time && !raid.state.shield;
      hit(boss.maxHp * 2);
      if (!boss.tierFury || boss.hp !== Math.floor(boss.maxHp / 2)) throw Error("Missing T4 fury");
      for (let i = 0; i < 20; i++) w.tick(.05);
      hit(boss.maxHp * 2);
      w.tick(.05);
      const cleared = w.enemies.every(mob => mob.dead || mob.removed || mob.state === "dead"), moveIn = raid.state.moveAt - raid.state.time;
      const loot = w.pickups.filter(p => !p.dead && ["loot", "drop"].includes(p.kind)).length;
      for (let i = 0; i < 100; i++) w.tick(.05);
      const status = document.querySelector("#dark-lord-raid").textContent;
      for (let i = 0; i < 64; i++) w.tick(.05);
      return { absorbed, stunned, dead: boss.dead, cleared, moveIn, status, floor: raid.state.floor,
        kept: w.runLoot.length + w.runCards.length + w.runJewels.length - before, loot };
    });
    assert.ok(Math.abs(next.absorbed[0] - .04) < 1e-3, "shield of " + next.absorbed[0]);
    assert.deepEqual(next.absorbed.slice(1), [800, 0]);
    assert.deepEqual([next.stunned, next.dead, next.cleared, next.floor], [true, true, true, floor + 1]);
    assert.ok(next.moveIn > 7.8 && next.moveIn <= 8);
    assert.match(next.status, /前往下一層/);
    assert.ok(next.kept >= 1, "loot follows the hero to the next floor: " + JSON.stringify(next));
    await page.waitForTimeout(400);
    assert.equal(await page.locator("#minimap-name").textContent(), `深淵湖地下洞穴 ${floor + 2} 樓`);
    await page.screenshot({ path: output + "floor-" + (floor + 2) + ".png" });
  }
  console.log(floors);
  assert.deepEqual(floors.map(f => f.boss), ["acidus", "hydrolancer", "detale"]);
  assert.deepEqual(floors.map(f => f.scale), [3.1, 2.6, 2.6]);
  assert.ok(Math.abs(floors[2].hp / listedHp - 1) < 1e-4, `${floors[2].hp} HP, listed as ${listedHp}`);
  assert.ok(floors.every(f => f.countdown && f.left === 300 && f.eggs <= 6 && f.alive >= 20), "bosses on time");
  assert.deepEqual([...new Set(floors.flatMap(f => f.monsters))].sort(), ["acidus_silver", "dragon_egg", "ferus", "ferus_green", "novus", "novus_yellow"]);

  const skills = await page.evaluate(() => {
    const t = window.abyss, w = t.world(), boss = w.bosses[0], player = w.player;
    const names = w.bossBrains.get(boss).skills.map(skill => t.d(skill.name));
    const table = ["detale", "acidus", "hydrolancer"].flatMap(id => [...t.Ec[id], ...t.extraSkills[id]]);
    // Leave only Detardeurus and the hero in the open, and cast by hand.
    Object.assign(w.raid.state, { barrier: Infinity, shield: 0, stun: 0 });
    w.bossBrains.delete(boss);
    boss.speedMult = 0;
    const spawnEnemy = w.spawnEnemy;
    w.spawnEnemy = () => null;
    for (const mob of [...w.enemies]) if (mob !== boss) w.forceKill(mob);
    for (const weapon of w.weapons) weapon.timer = 99999;
    // Stand the boss where everything to its east is in sight.
    const clear = (x, y, reach) => w.walk.walkable(x, y) && [-.6, -.3, 0, .3, .6]
      .every(a => w.walk.lineClear(x, y, x + Math.cos(a) * reach, y + Math.sin(a) * reach));
    let post, open = 0;
    for (let x = w.bounds.x0; x < w.bounds.x1; x += 32) for (let y = w.bounds.y0; y < w.bounds.y1; y += 32) {
      let reach = 0;
      while (reach < 640 && clear(x, y, reach + 40)) reach += 40;
      if (reach > open) { open = reach; post = { x, y }; }
    }
    const hits = [], hurt = w.hurtPlayer;
    w.hurtPlayer = (amount, enemy, share, magic) => hits.push([+(amount / boss.damage).toFixed(2), !!share, !!magic]);
    function cast(name, { distance = 150, roll = Math.random, stop, dodge = 0, free = false }) {
      hits.length = 0;
      boss.x = post.x; boss.y = post.y;
      const target = { x: post.x + distance, y: post.y };
      const skill = table.find(skill => t.d(skill.name) === name);
      const seconds = skill.run(w, boss, { aim: () => target, rnd: roll });
      const hero = [post.x + Math.cos(dodge) * distance, post.y + Math.sin(dodge) * distance];
      [player.x, player.y] = hero;
      for (let at = 0; at < (stop ?? seconds + .8); at += .05) {
        if (!free) [player.x, player.y] = hero;
        w.tick(.05);
      }
      w.renderWorld();
      return hits.map(hit => [...hit]);
    }
    t.cast = cast;
    const result = { names, open, fire: cast("火焰吐息", {}), fireEdge: cast("火焰吐息", { dodge: .7 }), fireFar: cast("火焰吐息", { distance: 620 }),
      dark: cast("暗黑吐息", { distance: 560 }), darkSide: cast("暗黑吐息", { distance: 320, dodge: .45 }),
      heads: [0, .5, -.5].map(dodge => cast("三首吐息", { distance: 420, dodge })), between: cast("三首吐息", { distance: 420, dodge: .25 }),
      close: cast("三首吐息", { distance: 10 }), bite: cast("三連咬擊", {}), pillar: cast("火柱", { distance: 185, roll: () => 0 }),
      pillarGap: cast("火柱", { distance: 272, roll: () => 0 }) };
    result.fear = { hit: cast("龍之恐懼", { free: true }), pushed: Math.hypot(player.x - post.x, player.y - post.y),
      reachable: w.walk.reachable(player.x, player.y), slow: w.buffValue("slow") };
    result.fearFar = cast("龍之恐懼", { distance: 430 });

    // Four eggs hatch where they lie unless the hero breaks them first.
    w.spawnEnemy = spawnEnemy;
    const spawn = w.spawn;
    w.spawn = () => {};
    [player.x, player.y] = [post.x + 300, post.y];
    const count = id => w.enemies.filter(mob => !mob.dead && !mob.removed && mob.def.id === id).length;
    cast("召喚龍蛋", { distance: 300 });
    result.eggs = count("dragon_egg");
    w.forceKill(w.enemies.find(mob => !mob.dead && mob.def.id === "dragon_egg"));
    for (let i = 0; i < 180; i++) w.tick(.05);
    result.hatched = [count("dragon_egg"), count("novus")];
    for (const mob of [...w.enemies]) if (mob !== boss) w.forceKill(mob);
    w.spawn = spawn;
    t.restore = () => { w.hurtPlayer = hurt; };
    return result;
  });
  assert.deepEqual(skills.names, ["火焰吐息", "暗黑吐息", "龍之恐懼"]);
  assert.ok(skills.open >= 600, "open ground " + skills.open);
  assert.deepEqual(skills.fire, [[10, false, true]]);
  assert.deepEqual([skills.fireEdge, skills.fireFar], [[], []]);
  assert.deepEqual(skills.dark, [[15, false, true]]);
  assert.deepEqual(skills.darkSide, []);
  assert.deepEqual(skills.heads, Array(3).fill([[2.2, false, true]]));
  assert.deepEqual(skills.between, []);
  assert.equal(skills.close.length, 1, "breaths that meet at the body hit once");
  assert.deepEqual(skills.bite, Array(3).fill([1.3, false, false]));
  assert.deepEqual(skills.pillar, [[1.8, false, true]]);
  assert.deepEqual(skills.pillarGap, []);
  assert.deepEqual(skills.fear.hit, [[2, false, false]]);
  assert.ok(skills.fear.pushed > 330 && skills.fear.pushed < 400, "pushed to " + skills.fear.pushed);
  assert.equal(skills.fear.reachable, true);
  assert.deepEqual(skills.fearFar, []);
  assert.equal(skills.eggs, 4);
  assert.deepEqual(skills.hatched, [0, 3]);
  for (const [file, name, options] of [
    ["fire-warning", "火焰吐息", { stop: .9 }], ["fire", "火焰吐息", { stop: 1.5 }],
    ["dark-warning", "暗黑吐息", { stop: 1.1 }], ["dark", "暗黑吐息", { stop: 1.6 }],
    ["fear", "龍之恐懼", { stop: 1.35 }], ["heads", "三首吐息", { stop: 1.4 }], ["pillars", "火柱", { stop: 1.45 }],
    ["fireballs", "火球", { stop: 1.1 }], ["eggs", "召喚龍蛋", { stop: .5 }],
  ]) {
    await page.evaluate(([name, options]) => {
      const t = window.abyss;
      t.world().state = "playing";
      t.cast(name, { distance: 260, ...options });
      t.world().state = "paused";
    }, [name, options]);
    await page.waitForTimeout(150);
    await page.screenshot({ path: output + file + ".png" });
    await page.evaluate(() => {
      const w = window.abyss.world();
      w.state = "playing";
      for (let i = 0; i < 60; i++) w.tick(.05);
    });
  }
  await page.evaluate(() => window.abyss.restore());

  const victory = await page.evaluate(() => {
    const t = window.abyss, w = t.world(), boss = w.bosses[0];
    w.state = "playing";
    w.damageEnemy(boss, boss.maxHp * 2, { src: "bash", final: true });
    if (!boss.tierFury) throw Error("Missing Detardeurus fury");
    for (let i = 0; i < 14; i++) w.tick(.05);
    w.damageEnemy(boss, boss.maxHp * 2, { src: "bash", final: true });
    w.tick(.05);
    const result = w.snapshot();
    if (!(result.closeAt > w.time)) throw Error("Missing pickup countdown");
    w.time = result.closeAt;
    w.tick(.05);
    const saved = t.st("lake");
    return { mvps: result.mvpsKilled, cleared: saved.stagesCleared.includes("abyss_03"),
      record: t.We[t.YG(saved) - 1]?.id };
  });
  assert.deepEqual(victory, { mvps: ["detale"], cleared: true, record: "abyss_03" });
  // Upper headgear is tier 4 here, so it can roll second job skills.
  const loot = await page.evaluate(() => {
    const t = window.abyss, stage = t.We.find(s => s.id === "abyss_03");
    const ids = [...new Set([...stage.monsters, ...stage.minis.map(m => m.id), stage.mvp.id].flatMap(mob => t.qi[mob].map(d => d.id)))];
    const skills = (id, tier) => new Set(Array.from({ length: 400 }, () => t.Sh(5, tier, id, "knight")).flat().filter(a => a.stat === "skill").map(a => a.skill));
    return { tier: stage.tier, rifles: ids.filter(id => t.Ae[id].wtype === "라이플").map(t.itemName),
      heads: ids.filter(id => t.Ae[id].slot === "head_top").map(id => [t.itemName(id), skills(id, 3).has("brandish_spear"), skills(id, 4).has("brandish_spear")]) };
  });
  assert.equal(loot.tier, 4);
  assert.equal(loot.rifles.length, 1);
  assert.equal(loot.heads.length, 10);
  assert.ok(loot.heads.some(([name]) => name === "龍之爪頭盔"));
  for (const [name, ...rolls] of loot.heads) assert.deepEqual(rolls, [false, true], name);
  // Falling on the second floor keeps everything found so far, and an unfinished
  // ordinary expedition waiting in the save is left alone.
  const fallen = await page.evaluate(async () => {
    const t = window.abyss;
    t.cl();
    const w = await t.enter(false), items = () => t.st("lake").inventory.length;
    t.kI("lake", { v: 1, stage: "gl_prison1", time: 78, level: 7 });
    const before = items(), exp = JSON.stringify([t.st("lake").level, t.st("lake").exp]);
    const run = seconds => { for (let i = 0; i < seconds * 20; i++) w.tick(.05); };
    run(1);
    w.raid.state.time = 179.9;
    run(.4);
    w.forceKill(w.bosses[0]);
    run(9);
    const loot = w.runLoot.length, floor = w.raid.state.floor;
    w.god = false;
    w.pickShieldUntil = 0;
    w.hp = 1;
    w.buffs.clear();
    for (let i = 0; i < 40 && !w.player.dead; i++) { w.hurtPlayer(1e9, null, true); w.tick(.05); }
    const dead = w.player.dead;
    for (let i = 0; i < 400 && w.state !== "over"; i++) w.tick(.05);
    return { floor, dead, over: w.state, loot, kept: items() - before, exp: exp !== JSON.stringify([t.st("lake").level, t.st("lake").exp]),
      saved: t.Ah("lake")?.stage };
  });
  assert.deepEqual([fallen.floor, fallen.dead, fallen.over, fallen.saved], [1, true, "over", "gl_prison1"]);
  assert.ok(fallen.loot >= 1 && fallen.kept === fallen.loot, "loot survives the defeat: " + JSON.stringify(fallen));
  await page.locator("#gameover:not(.hidden)").waitFor();
  await page.waitForTimeout(500);
  await page.screenshot({ path: output + "defeat.png" });
  await page.evaluate(() => window.abyss.td("lake"));

  // Each level and speed picked in the panel reaches the battle.
  const levels = [];
  for (const [raid, name, pace] of [[0, "簡單", 3], [1, "標準", 1], [2, "困難", 2]]) {
    await page.evaluate(() => {
      window.abyss.cl();
      for (const id of ["gameover", "npc-dialog"]) window.abyss.close(id);
      window.abyss.openSpecialDungeons("lake", () => {});
      document.querySelector('#sd-list [data-stage="abyss_03"]').click();
    });
    await page.locator(`#sd-detail [data-raid-raid="${raid}"]`).click();
    await page.locator(`#sd-detail [data-raid-pace="${pace}"]`).click();
    assert.deepEqual(await picked(), [name, "x" + pace]);
    if (raid === 2) await page.screenshot({ path: output + "levels.png", animations: "disabled" });
    levels.push(await page.evaluate(async () => {
      const w = await window.abyss.depart(), { raid } = w, enemy = id => w.spawnEnemy(id, 1, false, { x: w.player.x + 200, y: w.player.y });
      window.abyss.close("special-dungeons");
      const mob = enemy("ferus"), boss = w.spawnBoss("detale", w.player.x + 200, w.player.y);
      const weights = window.abyss.qi.detale.map(({ id, rate }) => window.abyss.ry(id, rate, true) * raid.loot);
      let rolls = 0;
      const dropJewel = w.dropJewel;
      w.dropJewel = () => { rolls++; };
      w.forceKill(boss);
      w.dropJewel = dropJewel;
      const from = w.time;
      await new Promise(resolve => setTimeout(resolve, 1500));
      return { pace: w.difficulty.pace, speed: (w.time - from) / 1.5, mob: mob.maxHp, hit: mob.damage, bossHp: boss.maxHp, bossHit: boss.damage,
        loot: raid.loot, gear: 1 - weights.reduce((p, n) => p * (1 - Math.min(1, n)), 1), rolls };
    }));
  }
  console.log(levels);
  assert.deepEqual(levels.map(l => [l.pace, l.loot, l.rolls]), [[3, 1, 4], [1, 2, 4], [2, 3, 5]]);
  for (const [i, l] of levels.entries()) assert.ok(Math.abs(l.bossHp / levelHp[i] - 1) < 1e-4, `${l.bossHp} HP, listed as ${levelHp[i]}`);
  // Hits grow by a quarter on standard and by 60% on hard.
  for (const key of ["hit", "bossHit"]) {
    const [easy, standard, hard] = levels.map(l => l[key]);
    assert.ok(Math.abs(standard / easy - 1.25) < .03 && Math.abs(hard / easy - 1.6) < .03, key + " " + [easy, standard, hard]);
  }
  assert.ok(levels[0].mob < levels[1].mob && levels[1].mob < levels[2].mob);
  assert.ok(levels[0].speed > levels[1].speed * 1.8 && levels[2].speed > levels[1].speed * 1.3, "battle speeds " + levels.map(l => l.speed));
  // The panel also fits a phone.
  await page.evaluate(() => window.abyss.cl());
  await page.setViewportSize({ width: 390, height: 844 });
  await page.evaluate(() => {
    window.abyss.openSpecialDungeons("lake", () => {});
    document.querySelector('#sd-list [data-stage="abyss_03"]').click();
  });
  const card = page.locator('#sd-list [data-stage="abyss_03"]');
  await card.scrollIntoViewIfNeeded();
  assert.ok((await card.boundingBox()).width >= 130, "readable cards on a phone");
  await page.locator('#sd-detail [data-raid-raid="0"]').scrollIntoViewIfNeeded();
  await page.waitForTimeout(300);
  await page.screenshot({ path: output + "levels-phone.png", animations: "disabled" });
  for (const button of await page.locator("#sd-detail .diff-bank button").all()) {
    const box = await button.boundingBox();
    assert.ok(box.x >= 0 && box.x + box.width <= 390, "button inside the phone screen");
  }
  await page.evaluate(() => window.abyss.close("special-dungeons"));
  await page.setViewportSize({ width: 1280, height: 900 });
  await verifyAbyssCards(page);
  assert.deepEqual(errors, []);
  console.log("Abyss Lake browser checks passed");
} finally {
  await browser?.close();
  server.kill();
}
