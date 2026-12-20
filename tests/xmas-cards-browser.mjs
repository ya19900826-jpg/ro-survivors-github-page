// Snow Festival cards in the real game (docs/xmas-cards.md): registry, art and names, mob drops in a
// Snow Festival run, boss cards from the Christmas balls, sockets and gear score, and each effect in combat.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { readFile, mkdir } from "node:fs/promises";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import { XMAS_BALLS } from "../ro-survivors-frontend-2026-12-02/standalone-xmas.js";
import { XMAS_CARDS, XMAS_BALL_CARDS } from "../ro-survivors-frontend-2026-12-02/standalone-xmas-cards.js";

const repo = fileURLToPath(new URL("../", import.meta.url));
await mkdir(new URL("../test-results/", import.meta.url), { recursive: true });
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

const source = await readFile(new URL("../ro-survivors-frontend-2026-12-02/build/main-B5fPZH1M.js", import.meta.url), "utf8");
const cardRoll = "o&&ge()<u&&";
assert.equal(source.split(cardRoll).length, 2);
// Test-only handles, added to the response in this isolated context only.
const hook = `
window.xmasCardTest={We,OI,II,io,st,Zi,An,cl,hide:()=>Gt.hide(),world:()=>W,Zt,Pt,Yo,Lh,ig,hl,K5,
  cardName:jt,cardImage:Ca,socketCard:vb,cardScore:Wl,balls:xmasFestivalControls,hooks:ns,app:Es};`;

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
  page.on("response", response => {
    const path = new URL(response.url()).pathname;
    if (response.status() >= 400 && path.includes("/assets/")) errors.push(path);
  });
  await page.route("**/build/main-B5fPZH1M.js", route => route.fulfill({
    contentType: "text/javascript", body: source.replace(cardRoll, "o&&(window.xmasCardRoll??ge())<u&&") + hook,
  }));
  await page.goto(url, { waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => window.xmasCardTest && !document.querySelector("#sp-play").disabled, undefined, { timeout: 120000 });

  // Registry, art and names.
  const registry = await page.evaluate(async cards => {
    const t = window.xmasCardTest;
    t.app.ticker.stop();
    t.hide();
    const out = {};
    for (const [monster, id] of Object.entries(cards)) {
      const card = t.Zt[id], art = new Image();
      art.src = t.cardImage(id);
      await art.decode();
      out[id] = { monster: card?.monster, tier: card?.tier, size: [art.naturalWidth, art.naturalHeight], name: t.cardName(id), expected: monster };
    }
    const unique = Object.values(t.Zt).filter(card => card.uniquePerCharacter).map(card => card.id);
    return { out, unique };
  }, XMAS_CARDS);
  for (const [id, card] of Object.entries(registry.out)) {
    assert.equal(card.monster, card.expected, id);
    assert.equal(card.tier, 4, id);
    assert.deepEqual(card.size, [300, 400], id);
  }
  assert.deepEqual(Object.fromEntries(Object.entries(registry.out).map(([id, c]) => [id, c.name])), {
    4235: "甜餅人卡片", 4196: "冰波利卡片", 4323: "卡崙寶寶卡片", 4293: "綠餅人卡片", 4297: "玩具士兵卡片", 4206: "邪惡禮盒卡片",
    4109: "聖誕南瓜先生卡片", 4417: "冰巨人卡片", 4415: "雪獸卡片", 4243: "安東尼奧卡片", 95101: "聖誕哥布靈卡片", 95102: "聖誕獸人卡片",
    4318: "冰暴騎士卡片", 4324: "卡崙卡片",
  });
  assert.deepEqual(registry.unique, [4142, 4318, 4324, 4625]);

  // A Snow Festival run: normal monsters drop their cards, bosses never do.
  const drops = await page.evaluate(async cards => {
    const t = window.xmasCardTest;
    const c = { ...t.OI("knight"), id: "xmas-cards", slot: 0, name: "聖誕卡片", job: "knight", look: { gender: "m", hair: 1, hairColor: 0, cloth: 0 },
      record: t.II(), createdAt: Date.now(), level: 70, jobLevel: 50 };
    t.io(c);
    await t.Zi(t.st(c.id), undefined, { ...t.An, bank: 1 }, "xmas");
    const g = t.world();
    await g.world3d.whenReady();
    g.god = true;
    g.spawnHold = true;
    const roll = ids => ids.flatMap(id => {
      const before = g.pickups.length;
      const unit = g.spawnEnemy(id, 1, false, { x: g.player.x + 80, y: g.player.y });
      g.forceKill(unit);
      return g.pickups.slice(before).filter(p => p.kind === "card").map(p => { p.dead = true; return [id, p.ref]; });
    });
    const mobs = ["cookie_xmas", "marin", "garm_baby", "cookie", "cruiser", "mystcase"];
    const bosses = g.script.bosses.map(b => b.id).concat("garm");
    window.xmasCardRoll = .00099;
    const mobDrops = roll(mobs);
    window.xmasCardRoll = 0;
    const bossDrops = roll(bosses);
    // The base rate is multiplied by the difficulty's loot multiplier, as in every stage.
    window.xmasCardRoll = .99;
    const misses = roll(mobs);
    delete window.xmasCardRoll;
    return { stage: g.stageId, mobDrops, bossDrops, misses };
  }, XMAS_CARDS);
  assert.equal(drops.stage, "xmas");
  assert.deepEqual(Object.fromEntries(drops.mobDrops), { cookie_xmas: 4235, marin: 4196, garm_baby: 4323, cookie: 4293, cruiser: 4297, mystcase: 4206 });
  assert.deepEqual(drops.bossDrops, []);
  assert.deepEqual(drops.misses, []);

  // Boss cards from the Christmas balls at Santa's.
  const balls = await page.evaluate(async ({ items, lists }) => {
    const t = window.xmasCardTest, stash = t.Pt();
    for (const item of items) stash.materials[item] = (stash.materials[item] ?? 0) + 2;
    t.Yo(stash);
    const before = { ...t.Pt().cards }, random = Math.random, got = {};
    try {
      for (const [index, list] of Object.entries(lists)) {
        Math.random = () => 0;
        await t.balls.roll(Number(index), 1);
        Math.random = () => .999;
        await t.balls.roll(Number(index), 1);
        got[index] = list.map(id => (t.Pt().cards[id] ?? 0) - (before[id] ?? 0));
      }
    } finally { Math.random = random; }
    return got;
  }, { items: XMAS_BALLS.map(b => b.item), lists: XMAS_BALL_CARDS });
  // Math.random() = 0 picks the first card of each ball; .999 misses the card roll.
  assert.deepEqual(balls, { 3: [1, 0, 0, 0, 0, 0], 4: [1], 5: [1] });

  // Sockets, stats and gear score. Stormy Knight and Garm count once with two copies.
  const stats = await page.evaluate(cards => {
    const t = window.xmasCardTest;
    const items = { weapon: 1105, armor: 2303, shield: 2103, garment: 2503, shoes: 2404, head_top: 2255, acc1: 2607 };
    const slotOf = { weapon: "weapon", armor: "armor", shield: "shield", garment: "garment", shoes: "shoes", headgear: "head_top", accessory: "acc1" };
    const out = {};
    for (const id of Object.values(cards)) {
      const slot = slotOf[t.Zt[id].compound];
      const gear = { ...t.Lh(items[slot], t.ig(items[slot], 4)), quality: 4, tier: 4, refine: 0, affixes: [] };
      const hero = { ...t.OI("knight"), job: "knight", inventory: [gear], equipped: { [slot]: gear.uid }, cards: { [id]: 2 } };
      const base = t.K5(hero), baseScore = t.hl(hero), single = t.cardScore(id, "knight");
      for (let i = 0; i < 2; i++) {
        const err = t.socketCard(hero, gear.uid, i, id);
        if (err) throw Error(`Socket #${id}: ${err}`);
      }
      const s = t.K5(hero);
      out[id] = { single, gained: t.hl(hero) - baseScore, ext: s.ext,
        vit: s.vit - base.vit, agi: s.agi - base.agi, str: s.str - base.str, armor: s.armor - base.armor,
        hp: s.maxHp / base.maxHp, speed: s.speedMult - base.speedMult, flee: s.flee - base.flee, crit: s.critChance - base.critChance,
        zeny: s.zenyMult - base.zenyMult, reduction: s.damageReduction - base.damageReduction, lowHp: s.lowHpDamage - base.lowHpDamage,
        damage: s.damageMult / base.damageMult };
    }
    return out;
  }, XMAS_CARDS);
  const close = (a, b, label) => assert.ok(Math.abs(a - b) < 1e-6, `${label}: ${a} != ${b}`);
  for (const [id, s] of Object.entries(stats)) {
    assert.ok(s.single > 0, `GS ${id}`);
    assert.equal(s.gained, (id === "4318" || id === "4324" ? 1 : 2) * s.single, `GS copies ${id}`);
  }
  assert.equal(stats[4235].vit, 2); close(stats[4235].ext.xmasCookieHeal, .1, "cookie");
  close(stats[4196].ext.xmasChillChance, .1, "marin");
  close(stats[4323].ext.xmasFrozenDamage, .5, "garm baby");
  close(stats[4293].speed, .1, "cookie speed");
  close(stats[4297].ext.xmasRangedPhysicalDamage, .16, "cruiser");
  close(stats[4206].flee, .04, "myst flee"); close(stats[4206].zeny, .3, "myst zeny");
  close(stats[4109].crit, .06, "jakk crit"); close(stats[4109].ext.xmasPumpkin, 2, "jakk pumpkin");
  assert.equal(stats[4417].vit, 4); close(stats[4417].ext.xmasIceGuard, .2, "ice titan");
  assert.ok(stats[4415].hp > 1.15, "snowier hp");
  close(stats[4243].reduction, .06, "antonio reduction"); close(stats[4243].ext.xmasGiftHeal, .1, "antonio meat");
  assert.equal(stats[95101].agi, 4); close(stats[95101].ext.xmasSnowball, .1, "goblin");
  assert.deepEqual([stats[95102].str, stats[95102].armor], [2, 2]);
  close(stats[95102].lowHp, .1, "orc damage"); close(stats[95102].ext.xmasLowHpGuard, .2, "orc guard");
  // Damage +10% counts once with two copies (the shared damage soft cap may trim it slightly).
  close(stats[4318].ext.xmasStormGust, .03, "stormy once");
  assert.ok(stats[4318].damage > 1.05 && stats[4318].damage <= 1.1 + 1e-9, `stormy damage ${stats[4318].damage}`);
  assert.equal(stats[4324].ext.xmasHowl, 1, "garm once"); close(stats[4324].speed, .05, "garm speed");
  // Max HP +4% once (about 1.04 through the HP formula; two copies would be about 1.08).
  assert.ok(stats[4324].hp > 1.03 && stats[4324].hp < 1.06, `garm hp ${stats[4324].hp}`);

  // Each effect through the real combat code.
  const combat = await page.evaluate(cruiserBonus => {
    const t = window.xmasCardTest, g = t.world(), p = g.player;
    const run = () => { for (const job of g.scheduled.splice(0)) job.fn(); };
    const spawn = (id, x, y = 0) => {
      const unit = g.spawnEnemy(id, 1, false, { x: p.x + x, y: p.y + y });
      unit.hp = unit.maxHp = 1e6;
      return unit;
    };
    const clear = () => { for (const e of g.enemies) { e.dead = true; e.removed = true; } g.enemies.length = 0; g.rebuildGrid(); };
    const random = Math.random;
    g.hitElementMult = () => 1;
    const ext = g.stats.ext;
    const out = {};
    clear();
    // Garm Baby: +25% against a frozen target, final hits have no random spread.
    Object.assign(ext, { xmasFrozenDamage: .25 });
    const a = spawn("cookie", 60), b = spawn("cookie", -60);
    b.freezeUntil = g.time + 5;
    g.rebuildGrid();
    const hit = (enemy, extra = {}) => { const hp = enemy.hp; g.damageEnemy(enemy, 100, { src: "atk_sword", final: true, bossTaken: true, ...extra }); return hp - enemy.hp; };
    out.frozen = hit(b) / hit(a);
    delete ext.xmasFrozenDamage;
    // Cruiser uses the attack's power type, including hybrid and Taekwon overrides.
    const far = spawn("cookie", 400);
    ext.xmasRangedPhysicalDamage = cruiserBonus / 2;
    const sources = ["atk_bow", "atk_gun", "atk_shuriken", "double_strafe", "arrow_shower",
      "atk_sword", "atk_rod", "arcane_shot", "tornado_kick", "venom_knife"];
    out.cruiser = Object.fromEntries(sources.map(src => [src, [hit(a, { src }), hit(far, { src })]]));
    ext.xmasRangedPhysicalDamage = cruiserBonus;
    out.cruiserStacked = hit(a, { src: "atk_bow" });
    delete ext.xmasRangedPhysicalDamage;
    // Storm Gust: damage and freeze after the hit, bosses are not frozen.
    clear();
    const target = spawn("cookie", 60), mob = spawn("marin", 120), boss = spawn("ice_titan", 60, 60);
    g.rebuildGrid();
    Object.assign(ext, { xmasStormGust: 1 });
    Math.random = () => 0;
    try { hit(target); } finally { Math.random = random; }
    const before = [target.hp, mob.hp, boss.hp];
    run();
    out.storm = { damaged: [before[0] - target.hp, before[1] - mob.hp, before[2] - boss.hp].map(v => v > 0),
      frozen: [target.freezeUntil > g.time, mob.freezeUntil > g.time, boss.freezeUntil > g.time], cooldown: g.xmasStormReadyAt - g.time };
    delete ext.xmasStormGust;
    // Christmas Jakk: a critical hit bursts a pumpkin on the other enemies nearby.
    clear();
    const crit = spawn("cookie", 60), side = spawn("cookie", 120);
    g.rebuildGrid();
    const critChance = g.stats.critChance;
    Object.assign(ext, { xmasPumpkin: 1 });
    g.stats.critChance = 1;
    g.damageEnemy(crit, 100, { src: "atk_sword", bossTaken: true });
    const sideBefore = side.hp;
    run();
    out.pumpkin = { side: sideBefore - side.hp, cooldown: g.xmasPumpkinReadyAt - g.time };
    g.stats.critChance = critChance;
    delete ext.xmasPumpkin;
    // Taking damage: Christmas Orc below 40% HP, Ice Titan in melee, Garm's howl.
    clear();
    g.god = false;
    g.pickShieldUntil = 0;
    Object.assign(g.stats, { maxHp: 1000, flee: 0, armor: 0, damageReduction: 0, def: 0 });
    const biter = spawn("cookie", 20);
    g.rebuildGrid();
    const receive = (damage, hp) => { g.hp = hp; g.hurtPlayer(damage, biter); return hp - g.hp; };
    out.orc = [receive(100, 300)];
    ext.xmasLowHpGuard = .1;
    out.orc.push(receive(100, 300), receive(100, 900));
    delete ext.xmasLowHpGuard;
    Object.assign(ext, { xmasIceGuard: 1 });
    receive(10, 900);
    out.iceTitan = biter.freezeUntil > g.time;
    delete ext.xmasIceGuard;
    biter.freezeUntil = 0;
    Object.assign(ext, { xmasHowl: 1 });
    out.howl = [receive(100, 350)];
    out.howl.push(receive(100, 250), biter.freezeUntil > g.time, g.xmasHowlReadyAt - g.time);
    delete ext.xmasHowl;
    g.god = true;
    // Antonio's meat and the Christmas Cookie's kill count.
    clear();
    Object.assign(ext, { xmasGiftHeal: .05 });
    g.xmasGiftAt = g.time;
    const pickups = g.pickups.length;
    for (const tick of t.hooks.tick) tick(g, 1 / 60);
    const meat = g.pickups.slice(pickups).filter(item => item.kind === "meat");
    out.meat = meat.map(item => item.value);

    delete ext.xmasGiftHeal;
    Object.assign(ext, { xmasCookieHeal: .05 });
    g.hp = 100;
    g.xmasCookieKills = 0;
    for (let i = 0; i < 25; i++) g.forceKill(spawn("cookie", 300));
    out.cookie = g.hp - 100;
    out.saved = JSON.parse(JSON.stringify(g.snapshot())).xmasCardState;
    delete ext.xmasCookieHeal;
    return out;
  }, stats[4297].ext.xmasRangedPhysicalDamage);
  close(combat.frozen, 1.25, "frozen damage");
  assert.deepEqual(combat.cruiser, {
    atk_bow: [108, 108], atk_gun: [108, 108], atk_shuriken: [108, 108], double_strafe: [108, 108], arrow_shower: [108, 108],
    atk_sword: [100, 100], atk_rod: [100, 100], arcane_shot: [100, 100], tornado_kick: [100, 100], venom_knife: [100, 100],
  });
  assert.equal(combat.cruiserStacked, 116);
  assert.deepEqual(combat.storm.damaged, [true, true, true]);
  assert.deepEqual(combat.storm.frozen, [true, true, false]);
  close(combat.storm.cooldown, 8, "storm cooldown");
  assert.ok(combat.pumpkin.side > 0, "pumpkin damage");
  close(combat.pumpkin.cooldown, 3, "pumpkin cooldown");
  assert.deepEqual(combat.orc, [100, 90, 100]);
  assert.equal(combat.iceTitan, true);
  assert.deepEqual(combat.howl.slice(0, 3), [100, 0, true]);
  close(combat.howl[3], 60, "howl cooldown");
  assert.deepEqual(combat.meat, [50]);
  assert.equal(combat.cookie, 50);
  assert.ok(combat.saved?.xmasStormReadyAt > 0 && combat.saved?.xmasHowlReadyAt > 0, "Saved cooldowns");

  assert.deepEqual(errors, []);
  console.log(JSON.stringify({ registry: Object.keys(registry.out).length, drops: drops.mobDrops.length, balls, combat }));
} finally {
  await browser?.close();
  server.kill();
}
