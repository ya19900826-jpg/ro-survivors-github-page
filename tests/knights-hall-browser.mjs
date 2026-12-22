import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import { verifyKnightsCards } from "./knights-cards-browser.mjs";

const root = new URL("../", import.meta.url);
const output = fileURLToPath(new URL("test-results/knights/", root));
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
  const errors = [];
  page.on("pageerror", error => { errors.push(error.message); console.error(error); });
  page.on("response", r => { if (r.status() >= 400 && r.url().includes("/assets/")) errors.push(r.url()); });
  const source = await readFile(new URL("ro-survivors-frontend-2026-12-02/build/main-B5fPZH1M.js", root), "utf8");
  // Control the egg and card rolls only in this isolated browser.
  const roll = "ge() < h.fixedEggChance";
  assert.equal(source.split(roll).length, 2);
  await page.route("**/build/main-B5fPZH1M.js", route => route.fulfill({
    contentType: "text/javascript", body: source.replace(roll, "window.knights.eggRoll < h.fixedEggChance")
      .replace("o&&ge()<u&&", "o&&(window.knights.cardRoll??ge())<u&&") + `
      window.knights = {
        We, Ff, EG, st, io, II, OI, YG, PARTY_STAGES, qi, Ae, d, cl, hide: () => Gt.hide(), world: () => W,
        Zt, Wl, jt, Ca, wn, sK, Rw, Pt, Lh, ig, K5, vb, removeCard: Xu, An, we, yg,
        eggRoll: .01, pets: Ln, settle: Pc, panel: A3, close: ve, petName: Aa, portrait: Tt,
        keeper: f9, awardIntimacy: z_, chronicle: wa, itemName: kt, petBonuses: F5,
        async enter(save, bossUp = 1, easy = 0) {
          await Zi(st("hall"), save, { ...An, bank: 1, bossUp, easy }, KNIGHTS_ID);
          await W.world3d.whenReady();
          W.god = true;
          if (!easy) W.events.onDrop = () => { W.state = "playing"; };
          W.walk.updateFlow(W.player.x, W.player.y);
          return W;
        },
      };
    `,
  }));
  await page.goto(url);
  await page.waitForFunction(() => window.knights && !document.querySelector("#sp-play")?.disabled, null, { timeout: 90000 });
  const menu = await page.evaluate(() => {
    const t = window.knights;
    t.hide();
    const hero = { ...t.OI("knight"), id: "hall", name: "騎士團測試", slot: 0, job: "knight", level: 68, jobLevel: 68,
      promotion: "knight", advancedJob: "lord_knight", glastRescued: true, look: { gender: "m", hair: 1, hairColor: 0, cloth: 0 },
      record: t.II(), createdAt: Date.now(), stagesCleared: ["biolab_story"], mvpsDefeated: ["timeholder"] };
    t.io(hero);
    const index = t.We.findIndex(s => s.id === "gl_knt01"), stage = t.We[index];
    const gates = [["timeholder", 999], ["lab_hunter", 579], ["lab_hunter", 580], ["ygnizem", 580]]
      .map(([boss, gs]) => t.Ff({ ...hero, mvpsDefeated: [boss] }, gs).includes(index));
    for (const id of [...stage.monsters, ...stage.minis.map(m => m.id), stage.mvp.id]) {
      if (!t.qi[id]?.length || t.qi[id].some(drop => !t.Ae[drop.id])) throw Error("Missing gear for " + id);
    }
    hero.mvpsDefeated.push("lab_hunter");
    t.io(hero);
    t.EG(t.st("hall"), () => {});
    document.querySelector("#stg-pages button:last-child").click();
    const card = document.querySelector('#stg-list [data-i="' + index + '"]');
    card.click();
    return { gates, previous: t.We[card.previousElementSibling.dataset.i].id, name: stage.name,
      party: t.PARTY_STAGES.includes(stage.id), detail: document.querySelector("#stg-detail").textContent };
  });
  assert.deepEqual(menu.gates, [false, false, true, true]);
  assert.equal(menu.previous, "biolab_b1");
  assert.equal(menu.name, "古城騎士團 1 樓");
  assert.equal(menu.party, true);
  for (const text of ["T4 · Lv 68–72", "闇●獵人", "580", "巨大白幽靈", "雄壯幽靈劍士", "迷幻之王", "幻影槍陣", "隕石術"]) {
    assert.ok(menu.detail.includes(text), menu.detail);
  }
  await page.waitForFunction(() => document.querySelectorAll("#stg-detail .stg-boss-face img").length === 3);
  await page.locator("#stg-list .sel").scrollIntoViewIfNeeded();
  await page.screenshot({ path: output + "picker.png", animations: "disabled" });
  const alice = page.locator("#stg-detail .rare-mob[data-mob=alice]");
  assert.equal(await alice.textContent(), "★ 稀有");
  await alice.hover();
  const tip = await page.locator("#skill-tip:not(.hidden)").textContent();
  assert.match(tip, /愛麗絲女僕.*★ 稀有 · 4:30 · 20%/s);
  assert.match(tip, /愛麗絲女僕寵物蛋 · 1%/);
  await page.screenshot({ path: output + "alice.png", animations: "disabled" });
  assert.match(tip, /愛麗絲女僕卡片/);
  await page.mouse.move(0, 0);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.locator("#stg-list .sel").scrollIntoViewIfNeeded();
  await page.screenshot({ path: output + "picker-mobile.png", animations: "disabled" });
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.locator("#stg-close").click();
  const start = await page.evaluate(async () => {
    const w = await window.knights.enter();
    return [w.map.name, w.player.x, w.player.y, w.itemTier(), w.itemLevel(), w.charExp.jobCap, w.spawnable(w.player.x, w.player.y)];
  });
  assert.deepEqual(start, ["gl_knt01", 2384, 3280, 4, 72, 100, true]);
  await page.waitForFunction(() => window.knights.world().time > .4);
  assert.equal(await page.locator("#minimap-name").textContent(), menu.name);
  await page.screenshot({ path: output + "hall.png" });

  const run = await page.evaluate(async () => {
    const t = window.knights, w = t.world(), seen = new Set(), bosses = [];
    if (w.mixPool.includes("alice")) throw Error("Alice in regular waves");
    // Force only this encounter's roll so the real waves and bosses still run.
    w.script = { ...w.script, rareMob: { ...w.script.rareMob, chance: 1 } };
    const encounters = [], announce = w.events.onAnnounce;
    w.events.onAnnounce = text => {
      if (text.includes("愛麗絲女僕")) {
        const [mob] = w.enemies.filter(e => e.def.id === "alice");
        if (!mob || mob.def.boss || !w.spawnable(mob.x, mob.y)) throw Error("Invalid Alice encounter");
        encounters.push(w.time);
        seen.add(mob.def.id);
      }
      announce(text);
    };
    function advance(until) {
      while (w.time < until) {
        if (w.state !== "playing") throw Error("Battle stopped at " + w.time + " " + w.state);
        w.tick(.05);
        if (Math.floor(w.time * 20) % 50 === 0) for (const mob of w.enemies) {
          if (mob.dead || mob.removed) continue;
          if (!w.spawnable(mob.x, mob.y)) throw Error(mob.def.id + " left the hall");
          if (!mob.def.boss) seen.add(mob.def.id);
        }
      }
    }
    for (const time of [180, 360, 540]) {
      advance(time - .15);
      if (w.bosses.length) throw Error("Early boss");
      advance(time + .2);
      const boss = w.bosses[0];
      if (!boss || !w.spawnable(boss.x, boss.y)) throw Error("Unreachable boss at " + time);
      bosses.push(boss.def.id);
      if (time === 540) break;
      w.damageEnemy(boss, boss.maxHp * 2, { src: "bash", final: true });
      if (!boss.tierFury || boss.hp !== Math.floor(boss.maxHp / 2)) throw Error("Missing T4 fury");
      advance(time + 12);
      w.forceKill(boss);
    }
    const snapshot = JSON.parse(JSON.stringify(w.snapshot()));
    if (snapshot.bosses[0]?.id !== "dark_illusion") throw Error("Missing Dark Illusion in save");
    // Simulate a player resuming the previous version's active 9:00 fight.
    snapshot.bosses[0].id = "abyss_commander";
    t.cl();
    const resumed = await t.enter(snapshot), illusion = resumed.bosses[0];
    if (illusion?.def.id !== "dark_illusion" || illusion.hp !== snapshot.bosses[0].hp ||
        !resumed.spawnable(illusion.x, illusion.y)) throw Error("Missing Dark Illusion after resume");
    resumed.state = "paused";
    return { monsters: [...seen].sort(), bosses, encounters, deadline: resumed.mvpUntil };
  });
  assert.equal(run.encounters.length, 1);
  assert.ok(Math.abs(run.encounters[0] - 270) < .1);
  assert.deepEqual(run.monsters, ["alice", "hall_khalitzburg", "hall_rideword", "raydric", "raydric_archer"]);
  assert.deepEqual(run.bosses, ["whisper_boss", "mighty_raydric", "dark_illusion"]);
  assert.ok(Math.abs(run.deadline - 720) < .1);

  const skills = await page.evaluate(() => {
    const t = window.knights, w = t.world(), boss = w.bosses[0], player = w.player;
    boss.x = player.x - 255; boss.y = player.y + 95;
    w.updateEnemies(0, 0);
    w.renderWorld();
    const skills = w.bossBrains.get(boss).skills;
    const hurt = w.hurtPlayer, home = { x: player.x, y: player.y };
    t.hits = [];
    w.hurtPlayer = (amount, source) => { if (source === boss) t.hits.push(amount); };
    t.cast = (name, dx, dy) => {
      Object.assign(player, home);
      skills.find(skill => t.d(skill.name) === name).run(w, boss, { aim: () => player });
      player.x += dx;
      player.y += dy;
    };
    t.step = n => { for (let i = 0; i < n; i++) w.updateFxList(50); };
    t.restore = () => { w.hurtPlayer = hurt; };
    t.cast("十字槍陣", 80, 80);
    t.step(20);
    player.view.position.set(player.x, player.y);
    w.renderWorld();
    return skills.map(skill => t.d(skill.name));
  });
  assert.deepEqual(skills, ["幻影槍陣", "幻影突擊", "隕石術", "十字槍陣"]);
  await page.screenshot({ path: output + "lances.png" });
  const victory = await page.evaluate(() => {
    const t = window.knights, w = t.world(), boss = w.bosses[0];
    t.step(25);
    t.cast("幻影槍陣", 80, 0);
    t.step(40);
    if (t.hits.length) throw Error("The warning moved with the player");
    t.cast("十字槍陣", 0, 0);
    t.step(45);
    if (t.hits.length !== 1) throw Error("Crossing should hit once");
    t.restore();
    w.state = "playing";
    w.damageEnemy(boss, boss.maxHp * 2, { src: "bash", final: true });
    if (!boss.tierFury) throw Error("Missing illusion fury");
    for (let i = 0; i < 14; i++) w.tick(.05);
    w.damageEnemy(boss, boss.maxHp * 2, { src: "bash", final: true });
    w.tick(.05);
    const result = w.snapshot();
    if (!(result.closeAt > w.time)) throw Error("Missing pickup countdown");
    w.time = result.closeAt;
    w.tick(.05);
    const saved = t.st("hall");
    return { mvps: result.mvpsKilled, cleared: saved.stagesCleared.includes("gl_knt01"),
      record: t.We[t.YG(saved) - 1]?.id };
  });
  assert.deepEqual(victory, { mvps: ["dark_illusion"], cleared: true, record: "gl_knt01" });
  if (await page.locator("#npc-dialog").isVisible()) await page.locator("#npc-options button").click();
  const normal = await page.evaluate(async () => {
    const t = window.knights;
    t.cl();
    let w = await t.enter(undefined, 0);
    w.script = { ...w.script, rareMob: { ...w.script.rareMob, chance: 0 } };
    w.time = 270;
    w.nextBoss = 1;
    w.spawn(.05);
    w.script.rareMob.chance = 1;
    w.tick(.05);
    if (w.enemies.some(e => e.def.id === "alice")) throw Error("Failed roll repeated");
    const snapshot = JSON.parse(JSON.stringify(w.snapshot()));
    t.cl();
    w = await t.enter(snapshot, 0);
    w.script = { ...w.script, rareMob: { ...w.script.rareMob, chance: 1 } };
    w.tick(.05);
    if (w.enemies.some(e => e.def.id === "alice")) throw Error("Resume repeated the roll");
    w.time = w.waveTime = 540;
    w.nextBoss = 2;
    w.spawn(.05);
    const boss = w.bosses[0], skills = w.bossBrains.get(boss).skills;
    const meteor = skills.find(s => t.d(s.name) === "隕石術");
    const hits = [], hurt = w.hurtPlayer;
    w.hurtPlayer = (damage, source, pure, magic) => {
      if (source === boss) hits.push({ damage, pure, magic });
    };
    const before = w.enemies.length;
    boss.busyUntil = w.time + meteor.run(w, boss, { aim: () => w.player, rnd: () => .5 });
    if (w.enemies.length !== before) throw Error("Meteor Storm summoned guards");
    for (let i = 0; i < 24; i++) w.tick(.05);
    if (hits.length) throw Error("Meteor hit before the warning ended");
    for (let i = 0; i < 3; i++) w.tick(.05);
    w.hurtPlayer = hurt;
    return { skills: skills.map(s => t.d(s.name)), hits, damage: boss.damage };
  });
  assert.deepEqual(normal.skills, skills.slice(0, 3));
  assert.deepEqual(normal.hits, [{ damage: normal.damage * 1.9, pure: false, magic: true }]);

  // Win the 1% roll on Easy, resume with the egg still on the ground and
  // collect it through the normal loot UI before settling the expedition.
  await page.evaluate(async () => {
    const t = window.knights;
    t.cl();
    t.close("gameover");
    t.eggRoll = .009999;
    const w = await t.enter(undefined, 0, 1);
    w.script = { ...w.script, rareMob: { ...w.script.rareMob, chance: 1 } };
    w.time = 270;
    w.nextBoss = 1;
    w.spawn(.05);
    const alice = w.enemies.find(e => e.def.id === "alice");
    if (!alice || w.difficulty.easy !== 1) throw Error("Missing Easy encounter");
    w.forceKill(alice);
    const save = JSON.parse(JSON.stringify(w.snapshot()));
    if (save.pickups.filter(p => p.kind === "egg" && p.ref === 9027).length !== 1) throw Error("Missing Alice Egg");
    t.cl();
    const resumed = await t.enter(save, 0, 1);
    const egg = resumed.pickups.find(p => p.kind === "egg" && p.ref === 9027);
    if (!egg || !resumed.noEgg.has("alice")) throw Error("Egg or drop lock lost");
    resumed.collect(egg);
    egg.dead = true;
    if (!resumed.runEggs.includes(9027) || t.pets().pets.alice) throw Error("Incorrect hatch timing");
  });
  assert.equal(await page.locator("#drop-reveal .dr-name").textContent(), "愛麗絲女僕寵物蛋");
  await page.locator("#drop-reveal .art").evaluate(img => img.decode());
  await page.locator("#announce.show").waitFor({ state: "detached" });
  await page.screenshot({ path: output + "alice-egg.png", animations: "disabled" });
  await page.locator("#drop-reveal .dr-get").click();
  await page.evaluate(() => {
    const t = window.knights;
    t.settle(true);
    if (t.pets().pets.alice?.intimacy !== 250) throw Error("Alice did not hatch");
    t.cl();
    t.close("gameover");
    t.close("npc-dialog");
    t.panel("hall");
  });
  await page.locator('#charpanel [data-tab="pets"]').click();
  await page.locator('#cp-pets [data-pet="alice"]').click();
  const detail = page.locator("#cp-pet-detail");
  assert.equal(await detail.locator(".eq-info > span.muted").textContent(), "牠的蛋由愛麗絲女僕掉落（古城騎士團 1 樓）。");
  await detail.locator(".pet-portrait img").evaluate(img => img.decode());
  assert.ok(await detail.locator(".pet-portrait img").evaluate(img =>
    img.getAttribute("src") === window.knights.portrait("alice_pet", 1.5)));
  await detail.locator("[data-pet-use]").click();
  await page.screenshot({ path: output + "alice-pet.png", animations: "disabled" });
  await detail.screenshot({ path: output + "alice-pet-detail.png", animations: "disabled" });
  await page.reload();
  await page.waitForFunction(() => window.knights && !document.querySelector("#sp-play")?.disabled, null, { timeout: 90000 });
  const pet = await page.evaluate(async () => {
    const t = window.knights;
    t.hide();
    const w = await t.enter(undefined, 0);
    const start = w.pet?.x;
    w.player.x += 130;
    for (let i = 0; i < 20; i++) w.tick(.05);
    return { id: t.st("hall").pet, name: t.petName("alice"), owned: w.noEgg.has("alice"),
      follows: w.pet?.x > start + 80 && Math.hypot(w.player.x - w.pet.x, w.player.y - w.pet.y) < 65,
      height: w.pet?.sprite.texture.height };
  });
  assert.equal(pet.id, "alice");
  assert.equal(pet.name, "愛麗絲女僕");
  assert.ok(pet.owned && pet.follows);
  assert.ok(pet.height > 50);
  await page.waitForFunction(() => window.knights.world().time > 1.1);
  await page.screenshot({ path: output + "alice-follower.png", animations: "disabled" });
  // Cross the loyalty threshold without adding any more boss kills.
  await page.evaluate(() => {
    const t = window.knights;
    t.cl();
    if (t.itemName(9120) !== "愛麗莎寵物蛋") throw Error("Missing Aliza egg name");
    if (t.chronicle().kills.dark_illusion !== 1) throw Error("Hall victory did not count");
    t.awardIntimacy("alice", (909 - t.pets().pets.alice.intimacy) * 5, []);
    t.keeper(() => {});
  });
  const evoTab = page.locator('#petkeeper [data-pk="evo"]');
  const evolve = page.locator('#pk-list [data-evo="aliza"]');
  await evoTab.click();
  assert.ok(await evolve.isDisabled());
  assert.match(await evolve.locator("..").innerText(), /愛麗絲女僕 → 愛麗莎[\s\S]*愛麗絲女僕必須達到忠誠/);
  await page.evaluate(() => window.knights.awardIntimacy("alice", 5, []));
  await evoTab.click();
  assert.ok(await evolve.isEnabled());
  await page.locator("#petkeeper .ro-window").screenshot({ path: output + "aliza-keeper.png", animations: "disabled" });
  await evolve.click();
  assert.equal(await evolve.count(), 0);
  assert.match(await page.locator("#pk-note").textContent(), /愛麗莎/);
  await page.locator("#pk-close").click();
  await page.evaluate(() => window.knights.panel("hall"));
  await page.locator('#charpanel [data-tab="pets"]').click();
  await page.locator('#cp-pets [data-pet="aliza"]').click();
  assert.equal(await detail.locator(".eq-name > b").textContent(), "愛麗莎");
  assert.equal(await detail.locator(".eq-info > span.muted").textContent(), "愛麗絲女僕達到忠誠（親密度 910）即可進化。");
  assert.match(await detail.innerText(), /\+3% 技能與肉類治療量/);
  assert.match(await detail.innerText(), /\+6% 技能與肉類治療量/);
  await detail.locator(".pet-portrait img").evaluate(img => img.decode());
  assert.ok(await detail.locator(".pet-portrait img").evaluate(img =>
    img.getAttribute("src") === window.knights.portrait("aliza_pet", 1.5)));
  await detail.locator("[data-pet-use]").click();
  await detail.screenshot({ path: output + "aliza-pet-detail.png", animations: "disabled" });
  await page.reload();
  await page.waitForFunction(() => window.knights && !document.querySelector("#sp-play")?.disabled, null, { timeout: 90000 });
  const evolved = await page.evaluate(async () => {
    const t = window.knights;
    t.hide();
    const { alice, aliza } = t.pets().pets;
    const benefits = (id, intimacy) => {
      const stats = { armor: 0, damageReduction: 0, potionMult: 1 };
      for (const bonus of t.petBonuses(id, { pets: { [id]: { intimacy } } })) bonus.apply(stats, 1);
      return stats;
    };
    const w = await t.enter(undefined, 0), start = w.pet?.x;
    if (w.stats.skillHealMult !== 1.03) throw Error("Aliza's healing bonus missing from the equipped character");
    w.player.x += 130;
    for (let i = 0; i < 20; i++) w.tick(.05);
    return { id: t.st("hall").pet, alice: alice.intimacy, aliza: aliza.intimacy,
      parent: benefits("alice", 910), neutral: benefits("aliza", aliza.intimacy),
      cordial: benefits("aliza", 750), loyal: benefits("aliza", 910),
      follows: w.pet?.x > start + 80 && w.pet.sprite.texture.height > 50 };
  });
  assert.deepEqual(evolved, { id: "aliza", alice: 910, aliza: 250, follows: true,
    parent: { armor: 2, damageReduction: .02, potionMult: 1 },
    neutral: { armor: 1, damageReduction: .01, potionMult: 1.03, skillHealMult: 1.03 },
    cordial: { armor: 1.5, damageReduction: .015, potionMult: 1.045, skillHealMult: 1.045 },
    loyal: { armor: 2, damageReduction: .02, potionMult: 1.06, skillHealMult: 1.06 } });
  await page.waitForFunction(() => window.knights.world().time > 1.1);
  await page.screenshot({ path: output + "aliza-follower.png", animations: "disabled" });
  await verifyKnightsCards(page);
  assert.deepEqual(errors, []);
  console.log("Chivalry picker, waves, bosses, victory, all seven cards, Alice Egg, resume, hatching, Aliza evolution and both followers passed.");
} finally {
  await browser?.close();
  server.kill();
}
