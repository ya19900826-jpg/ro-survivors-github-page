import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import { verifyPrisonCards } from "./prison-cards-browser.mjs";
import { verifyZealotusPet } from "./zealotus-pet-browser.mjs";

// PRISON_PREVIEW=1 also rewrites assets/stages/gl_prison1.jpg from the native map.
const root = new URL("../", import.meta.url);
const output = fileURLToPath(new URL("test-results/prison/", root));
const preview = fileURLToPath(new URL("ro-survivors-frontend-2026-12-02/assets/stages/gl_prison1.jpg", root));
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
  await page.route("**/build/main-B5fPZH1M.js", route => route.fulfill({
    contentType: "text/javascript", body: source
      .replace("o&&ge()<u&&", "o&&(window.prison.cardRoll??ge())<u&&")
      .replace("ge()<un(!!e.def.boss)*c", "(window.prison.eggRoll??ge())<un(!!e.def.boss)*c")
      .replace("prisonCardCounter(this,t,ge)", "prisonCardCounter(this,t,()=>window.prison.luck??ge())")
      .replace("race: jr[enemy.def.id]?.race, random: ge,", "race: jr[enemy.def.id]?.race, random: () => window.prison.luck ?? ge(),") + `
      window.prison = {
        jt, sK, Ca, An, Zt, wn, Wl, vb, Lh, ig, yg, jr, we, close: ve,
        eggRoll: 1, Sh, pets: Ln, settle: Pc, panel: A3, petName: Aa, portrait: Tt, itemName: kt, awardIntimacy: z_, petTexts: vu,
        We, Ff, EG, st, io, II, OI, YG, PARTY_STAGES, qi, Ae, d, cl, Ec, hide: () => Gt.hide(), world: () => W,
        async enter(save) {
          await Zi(st("cells"), save, { ...An, bank: 1, bossUp: 1 }, PRISON_ID);
          await W.world3d.whenReady();
          W.god = true;
          W.events.onDrop = () => { W.state = "playing"; };
          W.walk.updateFlow(W.player.x, W.player.y);
          return W;
        },
      };
    `,
  }));
  await page.goto(url);
  await page.waitForFunction(() => window.prison && !document.querySelector("#sp-play")?.disabled, null, { timeout: 90000 });
  const menu = await page.evaluate(() => {
    const t = window.prison;
    t.hide();
    const hero = { ...t.OI("knight"), id: "cells", name: "監獄測試", slot: 0, job: "knight", level: 72, jobLevel: 72,
      promotion: "knight", advancedJob: "lord_knight", glastRescued: true, look: { gender: "m", hair: 1, hairColor: 0, cloth: 0 },
      record: t.II(), createdAt: Date.now(), stagesCleared: ["biolab_story"], mvpsDefeated: ["lab_hunter"] };
    t.io(hero);
    const index = t.We.findIndex(s => s.id === "gl_prison1"), stage = t.We[index];
    const gates = [["lab_hunter", 999], ["dark_illusion", 609], ["dark_illusion", 610], ["whisper_boss", 610]]
      .map(([boss, gs]) => t.Ff({ ...hero, mvpsDefeated: [boss] }, gs).includes(index));
    for (const id of [...stage.monsters, ...stage.minis.map(m => m.id), stage.mvp.id]) {
      if (!t.qi[id]?.length || t.qi[id].some(drop => !t.Ae[drop.id])) throw Error("Missing gear for " + id);
    }
    hero.mvpsDefeated.push("dark_illusion");
    t.io(hero);
    t.EG(t.st("cells"), () => {});
    document.querySelector("#stg-pages button:last-child").click();
    const card = document.querySelector('#stg-list [data-i="' + index + '"]');
    card.click();
    return { gates, previous: t.We[card.previousElementSibling.dataset.i].id, name: stage.name,
      party: t.PARTY_STAGES.includes(stage.id), detail: document.querySelector("#stg-detail").textContent };
  });
  // Only the Chivalry MVP opens the cell block; its 3:00 miniboss does not.
  assert.deepEqual(menu.gates, [false, false, true, false]);
  assert.equal(menu.previous, "gl_knt01");
  assert.equal(menu.name, "古城監獄 2 樓");
  assert.equal(menu.party, true);
  for (const text of ["T4 · Lv 72–76", "迷幻之王", "610", "艾斯恩魔女", "瑞比歐", "邪惡使者", "鎖鏈"]) {
    assert.ok(menu.detail.includes(text), text + " in " + menu.detail);
  }
  await page.waitForFunction(() => document.querySelectorAll("#stg-detail .stg-boss-face img").length === 3);
  await page.locator("#stg-list .sel").scrollIntoViewIfNeeded();
  await page.screenshot({ path: output + "picker.png", animations: "disabled" });
  await page.locator("#stg-close").click();

  const start = await page.evaluate(async () => {
    const w = await window.prison.enter();
    return [w.map.name, w.itemTier(), w.itemLevel(), w.charExp.jobCap, w.spawnable(w.player.x, w.player.y)];
  });
  assert.deepEqual(start, ["gl_prison1", 4, 76, 100, true]);
  await page.waitForFunction(() => window.prison.world().time > .4);
  assert.equal(await page.locator("#minimap-name").textContent(), menu.name);
  await page.screenshot({ path: output + "cells.png" });
  if (process.env.PRISON_PREVIEW) {
    // A scenery view of the yard and its north cells, without the HUD or the hero.
    await page.evaluate(() => {
      const w = window.prison.world();
      w.state = "paused";
      for (const mob of w.enemies) w.forceKill?.(mob);
      w.player.view.visible = false;
      document.body.classList.add("prison-preview");
      const style = document.createElement("style");
      // Only the 3D map canvas stays visible: no HUD, hero, monsters or effects.
      style.textContent = "body.prison-preview * { visibility: hidden !important; }" +
        "body.prison-preview #stage, body.prison-preview #stage canvas { visibility: visible !important; }";
      document.head.append(style);
      w.player.y -= 520;
      w.renderWorld();
    });
    await page.waitForTimeout(800);
    await page.screenshot({ path: preview, type: "jpeg", quality: 88, clip: { x: 0, y: 160, width: 1280, height: 500 } });
    await page.evaluate(() => {
      const w = window.prison.world();
      w.player.y += 520;
      w.player.view.visible = true;
      document.body.classList.remove("prison-preview");
      w.state = "playing";
    });
  }

  const run = await page.evaluate(() => {
    const w = window.prison.world(), seen = new Set(), bosses = [];
    function advance(until) {
      while (w.time < until) {
        if (w.state !== "playing") throw Error("Battle stopped at " + w.time + " " + w.state);
        w.tick(.05);
        if (Math.floor(w.time * 20) % 50 === 0) for (const mob of w.enemies) {
          if (mob.dead || mob.removed) continue;
          if (!w.spawnable(mob.x, mob.y)) throw Error(mob.def.id + " left the cell block");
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
    return { monsters: [...seen].sort(), bosses, deadline: w.mvpUntil };
  });
  assert.deepEqual(run.monsters,
    ["injustice", "phendark", "prison_cramp", "prison_hunter_fly", "rybio", "skel_prisoner", "zombie_prisoner"]);
  assert.deepEqual(run.bosses, ["rybio_boss", "injustice_boss", "zealotus"]);
  assert.ok(Math.abs(run.deadline - 720) < .1);

  const skills = await page.evaluate(() => {
    const t = window.prison, w = t.world(), boss = w.bosses[0], player = w.player;
    const names = w.bossBrains.get(boss).skills.map(skill => t.d(skill.name));
    const table = [...w.bossBrains.get(boss).skills, ...t.Ec.rybio_boss, ...t.Ec.injustice_boss];
    // Leave only Zealotus and the hero in the open yard, and cast by hand.
    w.bossBrains.delete(boss);
    boss.speedMult = 0;
    w.spawnEnemy = () => null;
    for (const mob of [...w.enemies]) if (mob !== boss) w.forceKill(mob);
    for (const weapon of w.weapons) weapon.timer = 99999;
    // Stand the boss where everything to its east is in sight.
    const clear = (x, y, reach) => w.walk.walkable(x, y) && [-.6, -.3, 0, .3, .6]
      .every(a => w.walk.lineClear(x, y, x + Math.cos(a) * reach, y + Math.sin(a) * reach));
    let post, open = 0;
    for (let x = w.bounds.x0; x < w.bounds.x1; x += 32) for (let y = w.bounds.y0; y < w.bounds.y1; y += 32) {
      let reach = 0;
      while (reach < 480 && clear(x, y, reach + 40)) reach += 40;
      if (reach > open) { open = reach; post = { x, y }; }
    }
    const hits = [], hurt = w.hurtPlayer;
    w.hurtPlayer = (amount, enemy, share, magic) => hits.push([+(amount / boss.damage).toFixed(2), !!share, !!magic]);
    function cast(name, { distance = 150, roll = Math.random, stop, dodge = 0 }) {
      hits.length = 0;
      boss.x = post.x; boss.y = post.y;
      const target = { x: post.x + distance, y: post.y };
      const skill = table.find(skill => t.d(skill.name) === name);
      const seconds = skill.run(w, boss, { aim: () => target, rnd: roll });
      const hero = [post.x + Math.cos(dodge) * distance, post.y + Math.sin(dodge) * distance];
      for (let at = 0; at < (stop ?? seconds + .8); at += .05) {
        [player.x, player.y] = hero;
        w.tick(.05);
      }
      w.renderWorld();
      return hits.map(hit => [...hit]);
    }
    t.cast = cast;
    const result = { names, open,
      whip: [.1, .9].map(roll => cast("鞭擊", { roll: () => roll })),
      edge: cast("鞭擊", { dodge: .37 }), outside: cast("鞭擊", { dodge: .6 }), far: cast("鞭擊", { distance: 330 }),
      // roll 0 sends one chain straight at the hero and leaves 45 degree gaps.
      chain: cast("鎖鏈之舞", { roll: () => 0 }), gap: cast("鎖鏈之舞", { roll: () => 0, dodge: Math.PI / 8 }),
      close: cast("鎖鏈之舞", { roll: () => 0, distance: 10 }),
      sonic: cast("音速投擲", {}), wave: cast("暗黑波動", {}), side: cast("暗黑波動", { dodge: .3 }),
    };
    result.jump = Array.from({ length: 8 }, () => {
      const hit = cast("瞬移", { distance: 320 });
      return { hit: hit.length, distance: Math.round(Math.hypot(boss.x - player.x, boss.y - player.y)),
        reachable: w.walk.reachable(boss.x, boss.y), alpha: boss.sprite.alpha };
    });
    t.restore = () => { w.hurtPlayer = hurt; };
    return result;
  });
  assert.deepEqual(skills.names, ["鞭擊", "鎖鏈之舞", "瞬移"]);
  assert.ok(skills.open >= 330, "open yard " + skills.open);
  assert.deepEqual(skills.whip, [[[15, false, false]], [[15, false, false]]], "each swing hits once, either way");
  assert.equal(skills.edge.length, 1);
  assert.deepEqual([skills.outside, skills.far], [[], []]);
  assert.deepEqual(skills.chain, [[10, false, false]]);
  assert.deepEqual(skills.gap, []);
  assert.equal(skills.close.length, 1, "chains that meet at the boss hit once");
  assert.deepEqual(skills.sonic, Array(3).fill([1.2, false, false]));
  assert.deepEqual(skills.wave, [[2, false, true]]);
  assert.deepEqual(skills.side, [[2, false, true]], "the second fan covers the first one's gap");
  for (const jump of skills.jump) {
    assert.deepEqual([jump.hit, jump.reachable, jump.alpha], [0, true, 1]);
    assert.ok(jump.distance >= 100 && jump.distance <= 170, JSON.stringify(jump));
  }
  for (const [file, name, options] of [
    ["whip-warning", "鞭擊", { stop: .7, roll: "low" }], ["whip", "鞭擊", { stop: 1.3, roll: "low" }],
    ["chains-warning", "鎖鏈之舞", { stop: 1.1 }], ["chains", "鎖鏈之舞", { stop: 1.75 }],
    ["sonic-blow", "音速投擲", { stop: 1.1 }], ["dark-wave", "暗黑波動", { stop: 1.4 }],
  ]) {
    await page.evaluate(([name, { stop, roll }]) => {
      const t = window.prison;
      t.world().state = "playing";
      t.cast(name, { stop, roll: roll ? () => .1 : Math.random });
      t.world().state = "paused";
    }, [name, options]);
    await page.screenshot({ path: output + file + ".png" });
    await page.evaluate(() => {
      const w = window.prison.world();
      w.state = "playing";
      for (let i = 0; i < 60; i++) w.tick(.05);
    });
  }
  await page.evaluate(() => window.prison.restore());

  const victory = await page.evaluate(() => {
    const t = window.prison, w = t.world(), boss = w.bosses[0];
    w.state = "playing";
    w.damageEnemy(boss, boss.maxHp * 2, { src: "bash", final: true });
    if (!boss.tierFury) throw Error("Missing Zealotus fury");
    for (let i = 0; i < 14; i++) w.tick(.05);
    w.damageEnemy(boss, boss.maxHp * 2, { src: "bash", final: true });
    w.tick(.05);
    const result = w.snapshot();
    if (!(result.closeAt > w.time)) throw Error("Missing pickup countdown");
    w.time = result.closeAt;
    w.tick(.05);
    const saved = t.st("cells");
    return { mvps: result.mvpsKilled, cleared: saved.stagesCleared.includes("gl_prison1"),
      record: t.We[t.YG(saved) - 1]?.id };
  });
  assert.deepEqual(victory, { mvps: ["zealotus"], cleared: true, record: "gl_prison1" });
  // Old headgear dropped here is tier 4, so it can roll second job skills.
  const loot = await page.evaluate(() => {
    const t = window.prison, stage = t.We.find(s => s.id === "gl_prison1");
    const ids = [...new Set([...stage.monsters, ...stage.minis.map(m => m.id), stage.mvp.id].flatMap(mob => t.qi[mob].map(d => d.id)))];
    const skills = (id, tier) => new Set(Array.from({ length: 400 }, () => t.Sh(5, tier, id, "knight")).flat().filter(a => a.stat === "skill").map(a => a.skill));
    const slots = {}, head = {};
    for (const id of ids) {
      const item = t.Ae[id], kind = item.wtype ?? item.slot;
      (slots[kind] ??= []).push(id);
      if (item.slot.startsWith("head")) head[id] = [skills(id, 3).has("brandish_spear"), skills(id, 4).has("brandish_spear")];
    }
    return { slots, head, spear: t.itemName(1416), stageTier: stage.tier };
  });
  assert.equal(loot.stageTier, 4);
  assert.equal(loot.spear, "邪靈之矛");
  for (const kind of ["검", "창", "도끼", "채찍", "악기", "권총", "책", "head_mid", "head_low"]) assert.ok(loot.slots[kind]?.length, kind);
  assert.equal(Object.keys(loot.head).length, 10);
  for (const [id, rolls] of Object.entries(loot.head)) assert.deepEqual(rolls, [false, true], id);
  await verifyPrisonCards(page, output);
  await verifyZealotusPet(page, output);
  assert.deepEqual(errors, []);
  console.log("Glast Heim Underprison browser checks passed");
} finally {
  await browser?.close();
  server.kill();
}
