import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import {
  XMAS_CARDS, XMAS_BALL_CARDS, XMAS_BALL_CARD_RATES, XMAS_UNIQUE_CARDS, COOKIE_FEAST, MARIN_CHILL, GARM_BABY_BITE,
  CRUISER_RANGED_DAMAGE, PUMPKIN, ICE_TITAN_GUARD, ANTONIO_GIFT, GOBLIN_SNOWBALL, ORC_RAGE, STORM_GUST, GARM_HOWL,
  registerXmasCards, xmasCardDamage, xmasCardResistance, xmasCardOnHit, xmasCardOnCrit, xmasCardOnKill, xmasCardTick,
  xmasCardHurt, xmasIceTitanGuard, installXmasCardHooks, captureXmasCardState, restoreXmasCardState,
} from "../ro-survivors-frontend-2026-12-02/standalone-xmas-cards.js";
import { XMAS_MONSTERS, XMAS_BALLS, XMAS_BALL_BOSSES } from "../ro-survivors-frontend-2026-12-02/standalone-xmas.js";
import { scoreStatChanges } from "../ro-survivors-frontend-2026-12-02/standalone-gear-score.js";

const root = new URL("../ro-survivors-frontend-2026-12-02/", import.meta.url);
const main = await readFile(new URL("build/main-B5fPZH1M.js", root), "utf8");
const data = await readFile(new URL("build/soul_linker-JI7_ZzFw.js", root), "utf8");
const manifest = JSON.parse(await readFile(new URL("assets/manifest.json", root), "utf8"));

// Records what each helper was given, so the card definitions can be read back.
function readCards() {
  const cards = {};
  const stat = name => value => ({ [name]: value });
  const helpers = {
    vit: stat("vit"), agi: stat("agi"), str: stat("str"), armor: stat("armor"), flee: stat("flee"), crit: stat("crit"),
    speed: stat("speed"), damage: stat("damage"), reduction: stat("reduction"), maxHpPct: stat("maxHpPct"),
    zeny: stat("zeny"), lowHpDamage: stat("lowHpDamage"),
    extra: (key, text) => value => ({ [key]: value, text: text(value) }),
    text: (es, en, zh) => zh,
  };
  registerXmasCards((id, monster, slot, bonuses) => { cards[id] = { monster, slot, bonuses: Object.assign({}, ...bonuses) }; }, helpers);
  return cards;
}

function fakeGame(extra = {}) {
  const scheduled = [];
  const game = {
    time: 100, pvp: false, hp: 1000, stats: { maxHp: 1000, atk: 200, matk: 300, ext: {} },
    player: { x: 0, y: 0, dead: false }, enemies: [], healed: 0, buffs: [], meat: [], countered: [],
    walk: { nearestWalkable: (x, y) => [Math.round(x), Math.round(y)] },
    schedule(t, fn) { scheduled.push({ t, fn }); },
    runScheduled() { for (const job of scheduled.splice(0)) job.fn(); },
    enemiesInRadius(x, y, r) { return this.enemies.filter(e => Math.hypot(e.x - x, e.y - y) <= r); },
    cardCounterDamage(enemy, amount, id) { enemy.hp -= amount; this.countered.push([enemy.id, amount, id]); },
    applyStatus(enemy, status) { if (status.slow) enemy.slowUntil = Math.max(enemy.slowUntil, this.time + status.slow * (enemy.def.boss ? .5 : 1)); },
    healPlayer(amount) { this.healed += amount; },
    addBuff(name, value, secs) { this.buffs.push([name, value, secs]); },
    lowHp() { return this.hp < this.stats.maxHp * .4; },
    ...extra,
  };
  return game;
}

let nextId = 0;
const enemy = (x, y = 0, boss) => ({ id: ++nextId, x, y, hp: 5000, dead: false, removed: false, trap: false, hiddenUntil: 0,
  freezeUntil: 0, chillUntil: 0, slowUntil: 0, petrified: true, def: { boss, radius: 20 } });

function withRandom(value, fn) {
  const random = Math.random;
  Math.random = () => value;
  try { return fn(); } finally { Math.random = random; }
}

test("14 cards: one per Snow Festival monster, original IDs except the two new festival monsters", () => {
  const cards = readCards();
  const monsters = XMAS_MONSTERS.filter(m => m.id !== "garm_pup").map(m => m.id);
  assert.deepEqual(Object.keys(XMAS_CARDS).sort(), monsters.sort());
  assert.deepEqual(Object.keys(cards).map(Number).sort((a, b) => a - b), Object.values(XMAS_CARDS).sort((a, b) => a - b));
  for (const [monster, id] of Object.entries(XMAS_CARDS)) assert.equal(cards[id].monster, monster);
  assert.deepEqual(Object.fromEntries(Object.entries(cards).map(([id, c]) => [id, c.slot])), {
    4235: "headgear", 4196: "weapon", 4323: "weapon", 4293: "shoes", 4297: "accessory", 4206: "garment",
    4109: "headgear", 4417: "armor", 4415: "garment", 4243: "shield", 95101: "shoes", 95102: "shield",
    4318: "weapon", 4324: "accessory",
  });
  assert.deepEqual(cards[4293].bonuses, { speed: .05 });
  assert.deepEqual(cards[4297].bonuses, { xmasRangedPhysicalDamage: .08, text: "遠程物理傷害 +8%。" });
  assert.deepEqual(cards[4415].bonuses, { maxHpPct: .08 });
  assert.deepEqual({ ...cards[4206].bonuses }, { flee: .02, zeny: .15 });
  assert.equal(cards[4323].bonuses.xmasFrozenDamage, .25);
  assert.equal(cards[4243].bonuses.reduction, .03);
  assert.equal(cards[4243].bonuses.xmasGiftHeal, .05);
  assert.deepEqual([cards[95102].bonuses.str, cards[95102].bonuses.armor, cards[95102].bonuses.lowHpDamage,
    cards[95102].bonuses.xmasLowHpGuard], [1, 1, .05, .1]);
  assert.deepEqual([cards[4324].bonuses.maxHpPct, cards[4324].bonuses.speed], [.04, .05]);
  assert.equal(cards[4318].bonuses.damage, .10);
  assert.match(cards[4323].bonuses.text, /對凍結或冰冷中的敵人傷害 \+25%/);
  assert.match(cards[4243].bonuses.text, /拾取回復最大 HP 的 5%/);
  assert.match(cards[95102].bonuses.text, /HP 低於 40% 時，受到的傷害 -10%/);
  assert.deepEqual([...XMAS_UNIQUE_CARDS], [4318, 4324]);
});

test("boss cards come from the Christmas balls at the Lantern Festival's odds", () => {
  const bossCard = id => XMAS_CARDS[id];
  for (const [boss, ball] of Object.entries(XMAS_BALL_BOSSES)) assert.ok(XMAS_BALL_CARDS[ball].includes(bossCard(boss)), boss);
  assert.deepEqual(Object.keys(XMAS_BALL_CARDS).map(Number), XMAS_BALLS.map(b => b.index));
  assert.deepEqual({ ...XMAS_BALL_CARD_RATES }, { 3: .01, 4: .02, 5: .02 });
  // Bosses never drop cards in battle in a local festival; normal monsters still roll the usual rate.
  assert.match(main, /u=l\|\|e\.def\.boss&&\(this\.difficulty\.easy===1\|\|localFestival\)\?0:/);
  assert.match(main, /const localFestivalCardRates=Object\.assign\(\[\.01,\.02,\.02\],XMAS_BALL_CARD_RATES\);/);
});

test("Cruiser boosts ranged physical hits at any distance and multiplies with Garm Baby", () => {
  const game = fakeGame();
  const near = enemy(10), far = enemy(500), frozen = enemy(50);
  const damage = (target, src) => xmasCardDamage(game, target, { src }, id => id === "atk_bow");
  assert.equal(damage(near, "atk_bow"), 1);
  game.stats.ext.xmasFrozenDamage = GARM_BABY_BITE;
  game.stats.ext.xmasRangedPhysicalDamage = CRUISER_RANGED_DAMAGE;
  assert.equal(damage(near, "atk_bow"), 1.08);
  assert.equal(damage(far, "atk_bow"), 1.08);
  assert.equal(damage(far, "atk_sword"), 1);
  assert.equal(damage(far), 1);
  frozen.freezeUntil = game.time + 1;
  assert.equal(damage(frozen, "atk_sword"), 1.25);
  frozen.freezeUntil = 0; frozen.chillUntil = game.time + 1;
  assert.equal(damage(frozen), 1.25);
  assert.equal(damage(frozen, "atk_bow"), 1.25 * 1.08);
  game.pvp = {};
  assert.equal(damage(frozen, "atk_bow"), 1);
});

test("Christmas Orc reduces damage below 40% HP, also with no attacker", () => {
  const game = fakeGame();
  game.stats.ext.xmasLowHpGuard = ORC_RAGE.reduction;
  game.hp = 400;
  assert.equal(xmasCardResistance(game), 0);
  game.hp = 399;
  assert.equal(xmasCardResistance(game), .1);
  game.pvp = {};
  assert.equal(xmasCardResistance(game), 0);
  // The reduction is added inside monsterCardResistance, so the damage-reduction cap still applies.
  assert.match(main, /const lowHpGuard = xmasCardResistance\(this\);\s*const info = jr\[attacker\?\.def\?\.id\];\s*if \(!info\) return lowHpGuard;/);
  assert.match(main, /reduction=Math\.min\(cap,this\.stats\.damageReduction\+[^;]*this\.monsterCardResistance\(t\)\)/);
});

test("Marin chills and Christmas Goblin slows on hit, bosses for half as long", () => {
  const game = fakeGame(), mob = enemy(10), boss = enemy(20, 0, "mini");
  game.stats.ext.xmasChillChance = MARIN_CHILL.chance;
  withRandom(.06, () => xmasCardOnHit(game, mob, 10));
  assert.equal(mob.chillUntil, 0);
  withRandom(.04, () => { xmasCardOnHit(game, mob, 10); xmasCardOnHit(game, boss, 10); });
  assert.deepEqual([mob.chillUntil, mob.slowUntil], [game.time + 2, game.time + 2]);
  assert.deepEqual([boss.chillUntil, boss.slowUntil], [game.time + 1, game.time + 1]);
  // No effect on a miss, on a dead target or in PvP.
  const other = enemy(30);
  withRandom(0, () => xmasCardOnHit(game, other, 0));
  assert.equal(other.chillUntil, 0);
  game.stats.ext = { xmasSnowball: GOBLIN_SNOWBALL.chance };
  withRandom(.04, () => { xmasCardOnHit(game, other, 5); xmasCardOnHit(game, boss, 5); });
  assert.equal(other.slowUntil, game.time + 3);
  assert.equal(boss.slowUntil, game.time + 1.5);
  game.pvp = {};
  const pvpTarget = enemy(40);
  withRandom(0, () => xmasCardOnHit(game, pvpTarget, 5));
  assert.equal(pvpTarget.slowUntil, 0);
});

test("Stormy Knight's Storm Gust damages and freezes around the target after the hit, with an 8 s cooldown", () => {
  const fx = [], game = fakeGame();
  const record = { impact: (...a) => fx.push(["impact", a[1]]), ring: () => fx.push(["ring"]), sound() {} };
  const target = enemy(0), mob = enemy(100), boss = enemy(120, 0, "mvp"), outside = enemy(141);
  game.enemies.push(target, mob, boss, outside);
  game.stats.ext.xmasStormGust = STORM_GUST.chance;
  withRandom(.031, () => xmasCardOnHit(game, target, 10, record));
  assert.equal(game.xmasStormReadyAt, undefined);
  withRandom(.02, () => xmasCardOnHit(game, target, 10, record));
  assert.equal(game.xmasStormReadyAt, game.time + 8);
  assert.equal(game.countered.length, 0, "Resolves after the triggering hit");
  game.runScheduled();
  const dealt = 3 * 300;
  assert.deepEqual(game.countered.map(([id, amount, card]) => [id, amount, card]),
    [[target.id, dealt, 4318], [mob.id, dealt, 4318], [boss.id, dealt, 4318]]);
  assert.ok(target.freezeUntil === game.time + 2 && mob.freezeUntil === game.time + 2 && !target.petrified);
  assert.equal(boss.freezeUntil, 0, "Bosses are not frozen");
  assert.equal(outside.hp, 5000);
  assert.deepEqual(fx, [["impact", "water"], ["ring"]]);
  withRandom(0, () => xmasCardOnHit(game, target, 10, record));
  game.runScheduled();
  assert.equal(game.countered.length, 3, "Cooldown");
  game.time += 8;
  withRandom(0, () => xmasCardOnHit(game, target, 10, record));
  game.runScheduled();
  assert.equal(game.countered.length, 6);
});

test("Christmas Jakk's pumpkin repeats a critical hit on the other enemies within 90", () => {
  const game = fakeGame(), target = enemy(0), near = enemy(90), far = enemy(91);
  game.enemies.push(target, near, far);
  assert.equal(xmasCardOnCrit(game, target, 500), false);
  game.stats.ext.xmasPumpkin = 1;
  assert.equal(xmasCardOnCrit(game, target, 0), false);
  assert.equal(xmasCardOnCrit(game, target, 500), true);
  assert.equal(game.xmasPumpkinReadyAt, game.time + PUMPKIN.cooldown);
  game.runScheduled();
  assert.deepEqual(game.countered, [[near.id, 500, 4109]]);
  assert.equal(xmasCardOnCrit(game, target, 500), false, "Cooldown");
  game.time += 3;
  game.enemies = [target];
  assert.equal(xmasCardOnCrit(game, target, 500), false, "No other enemy: no cooldown spent");
  assert.equal(game.xmasPumpkinReadyAt, game.time);
  // Only real critical hits: the call sits after the critical roll, and card damage never crits.
  assert.match(main, /f&&y>0&&xmasCardOnCrit\(this,e,y,xmasCardFx\);if\(e\.flash=110/);
});

test("Christmas Cookie heals every 25 kills; Antonio drops 5% meat every 20 s", () => {
  const game = fakeGame();
  game.stats.ext.xmasCookieHeal = COOKIE_FEAST.heal;
  for (let i = 0; i < 24; i++) xmasCardOnKill(game);
  assert.equal(game.healed, 0);
  xmasCardOnKill(game);
  assert.equal(game.healed, 50);
  assert.equal(game.xmasCookieKills, 0);
  const meat = [], fx = { meat: (g, x, y, share) => meat.push([x, y, share]) };
  game.stats.ext.xmasGiftHeal = ANTONIO_GIFT.heal;
  xmasCardTick(game, fx);
  assert.equal(game.xmasGiftAt, game.time + 20);
  game.time += 19.9;
  xmasCardTick(game, fx);
  assert.equal(meat.length, 0);
  game.time += .1;
  withRandom(0, () => xmasCardTick(game, fx));
  assert.deepEqual(meat, [[70, 0, .05]]);
  // dropMeat heals max(30, 15% of max HP) x share: the card passes 5% / 15%.
  assert.match(main, /meat: \(game, x, y, share\) => game\.dropMeat\(x, y, share \/ M7\)/);
  assert.match(main, /dropMeat\(e,t,s=1\)\{this\.lastMeatAt=this\.time,this\.dropPickup\("meat",e,t,Math\.round\(Math\.max\(\$7,this\.stats\.maxHp\*M7\)\*s\)\)\}/);
  assert.match(main, /,M7=\.15/);
});

test("Garm howls once when HP crosses 30%, freezing normal monsters and blocking damage for 2 s", () => {
  const game = fakeGame(), mob = enemy(200), boss = enemy(100, 0, "mvp"), outside = enemy(301);
  game.enemies.push(mob, boss, outside);
  game.stats.ext.xmasHowl = 1;
  assert.equal(xmasCardHurt(game, 600), 600, "Still above 30%");
  game.hp = 700;
  assert.equal(xmasCardHurt(game, 700), 700, "A lethal hit does not howl");
  assert.equal(game.buffs.length, 0);
  assert.equal(xmasCardHurt(game, 401), 401);
  assert.deepEqual(game.buffs, [["immune", 1, 2]]);
  assert.deepEqual([mob.freezeUntil, boss.freezeUntil, outside.freezeUntil], [game.time + 3, 0, 0]);
  assert.equal(game.xmasHowlReadyAt, game.time + 60);
  xmasCardHurt(game, 401);
  assert.equal(game.buffs.length, 1, "Cooldown");
  // hurtPlayer returns before any damage while the immune buff is active.
  assert.match(main, /this\.buffValue\("immune"\)>0\|\|this\.pickShieldUntil>this\.time\)return;/);
});

test("Ice Titan freezes melee attackers only", () => {
  const game = fakeGame(), melee = enemy(30), ranged = enemy(36), boss = enemy(10, 0, "mini");
  game.stats.ext.xmasIceGuard = ICE_TITAN_GUARD.chance;
  withRandom(.09, () => {
    assert.equal(xmasIceTitanGuard(game, ranged), false);
    assert.equal(xmasIceTitanGuard(game, boss), false);
    assert.equal(xmasIceTitanGuard(game, melee), true);
  });
  assert.equal(melee.freezeUntil, game.time + 2);
  withRandom(.1, () => assert.equal(xmasIceTitanGuard(game, enemy(5)), false));
  game.pvp = {};
  withRandom(0, () => assert.equal(xmasIceTitanGuard(game, enemy(5)), false));
  assert.match(main, /this\.reflectHighOrcHit\(t, l\);\s*xmasIceTitanGuard\(this, t\);/);
  assert.match(main, /game\.reflectHighOrcHit\(enemy,amount\);xmasIceTitanGuard\(game,enemy\);/);
});

test("cooldowns, the next meat and the cookie count survive a save", () => {
  const game = fakeGame();
  assert.deepEqual(captureXmasCardState(game), {});
  Object.assign(game, { xmasStormReadyAt: game.time + 5, xmasHowlReadyAt: game.time + 40, xmasGiftAt: game.time + 7, xmasCookieKills: 12 });
  const saved = JSON.parse(JSON.stringify(captureXmasCardState(game)));
  const next = fakeGame({ time: 3 });
  restoreXmasCardState(next, { ...saved.xmasCardState, xmasPumpkinReadyAt: 99, xmasCookieKills: 12 });
  assert.deepEqual([next.xmasStormReadyAt, next.xmasHowlReadyAt, next.xmasGiftAt, next.xmasPumpkinReadyAt, next.xmasCookieKills],
    [8, 43, 10, 6, 12]);
  restoreXmasCardState(next, { xmasCookieKills: 99 });
  assert.equal(next.xmasCookieKills, 24);
  assert.match(main, /\.\.\.captureClockCardTimers\(this\),\.\.\.captureXmasCardState\(this\),/);
  assert.match(main, /restoreXmasCardState\(this,e\.xmasCardState\);/);
});

test("hooks run through the game's hook lists and the bundle registers the cards", () => {
  const hooks = { damageMult: [], hit: [], kill: [], tick: [], hurt: [] };
  installXmasCardHooks(hooks, {}, id => id === "atk_gun");
  assert.deepEqual(Object.values(hooks).map(list => list.length), [1, 1, 1, 1, 1]);
  const game = fakeGame();
  game.stats.ext.xmasRangedPhysicalDamage = CRUISER_RANGED_DAMAGE * 2;
  assert.equal(hooks.damageMult[0](game, enemy(5), { src: "atk_gun" }), 1.16);
  assert.equal(hooks.hurt[0](game, 123), 123);
  assert.match(main, /installXmasCardHooks\(ns, xmasCardFx, isRangedPhysicalSkill\);/);
  assert.match(data, /registerXmasCards\(\(id, monster, slot, bonuses\) => \{\s*de\(id, monster, slot, 4, bonuses\);\s*\}/);
  assert.match(data, /for \(const id of XMAS_UNIQUE_CARDS\) Df\[id\]\.uniquePerCharacter = true;/);
  for (const id of Object.values(XMAS_CARDS)) {
    const card = manifest.cards[id];
    assert.ok(card?.name && card.image, id);
    assert.equal(card.image, `cards/${id === 95101 ? 4060 : id === 95102 ? 4066 : id}.png`);
  }
});

test("every Snow Festival effect has a finite, positive gear score", () => {
  // The game's combat weights (H5 in the main bundle).
  const source = main.match(/const H5=(\{damageMult:250,[^}]*\})/)[1];
  const weights = Function(`return ${source}`)();
  const score = ext => scoreStatChanges({ ext: {} }, { ext }, weights, {}, true, {});
  for (const [key, value] of Object.entries({ xmasCookieHeal: .05, xmasChillChance: .05, xmasFrozenDamage: .25,
    xmasRangedPhysicalDamage: .08, xmasPumpkin: 1, xmasIceGuard: .1, xmasGiftHeal: .05, xmasSnowball: .05, xmasLowHpGuard: .1,
    xmasStormGust: .03, xmasHowl: 1 })) {
    const value_ = score({ [key]: value });
    assert.ok(Number.isFinite(value_) && value_ > 0, key);
  }
  assert.equal(score({}), 0);
  // The Snow Festival terms never turn into NaN when a weight is missing.
  const partial = { ...weights };
  delete partial.areaMult;
  assert.ok(Number.isFinite(scoreStatChanges({ ext: {} }, { ext: { xmasPumpkin: 1, xmasStormGust: .03 } }, partial, {}, true, {})));
});
