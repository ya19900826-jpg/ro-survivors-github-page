import assert from "node:assert/strict";

const names = {
  4378: "俄希托斯卡片", 4379: "灰俄希托斯卡片", 4380: "紅貝勒斯卡片", 4381: "綠貝勒斯卡片", 4382: "黃諾博斯卡片",
  4383: "諾博斯卡片", 4384: "三頭龍卡片", 4385: "龍蛋卡片", 4386: "迪塔勒泰晤勒斯卡片",
};
const mobs = { novus: 4383, novus_yellow: 4382, ferus: 4380, ferus_green: 4381, acidus_silver: 4379, dragon_egg: 4385 };
const bosses = { acidus: 4378, hydrolancer: 4384, detale: 4386 };

export async function verifyAbyssCards(page) {
  const drops = await page.evaluate(async ({ mobs, bosses }) => {
    const t = window.abyss;
    t.cl();
    const game = await t.enter(false);
    function kill(ids, roll) {
      game.setDifficulty({ ...t.An, easy: 0 });
      t.cardRoll = roll;
      return ids.flatMap(id => {
        const start = game.pickups.length;
        game.forceKill(game.spawnEnemy(id, 1, false, { x: game.player.x + 150, y: game.player.y }));
        return game.pickups.slice(start).filter(p => p.kind === "card").map(p => { p.dead = true; return [id, p.ref]; });
      });
    }
    // The raid doubles every drop. Its 2.5 times larger crowd shares the monster rate.
    const found = [...kill(mobs, .00079), ...kill(bosses, .01999)];
    const misses = [...kill(mobs, .0008), ...kill(bosses, .02)];
    t.cardRoll = 1;
    const cards = {}, texts = {};
    for (const [mob, id] of found) {
      const img = new Image();
      img.src = t.Ca(id);
      await img.decode();
      if (img.naturalWidth !== 300 || img.naturalHeight !== 400) throw Error("Invalid card art " + id);
      if (!t.sK().get(id)?.some(entry => entry.mob === mob)) throw Error("Missing source " + mob);
      // Only wizards use the two fire spells, but the score never reads the build.
      if (!(t.Wl(id, "wizard") > 0)) throw Error("Missing card score " + id);
      cards[id] = t.jt(id);
      texts[id] = t.wn(t.Zt[id].bonuses).join(" ");
    }
    return { found: Object.fromEntries(found), misses, cards, texts };
  }, { mobs: Object.keys(mobs), bosses: Object.keys(bosses) });
  assert.deepEqual(drops.found, { ...mobs, ...bosses });
  assert.deepEqual(drops.misses, []);
  assert.deepEqual(drops.cards, names);
  for (const [id, text] of Object.entries({
    4378: /8%.*HP|HP.*8%/, 4379: /\+3 冷卻縮減/, 4380: /火柱攻擊和隕石術的傷害 \+8%/, 4381: /VIT.*5%/, 4382: /60.*1/,
    4383: /5% 機率致盲攻擊者 3 秒/, 4384: /8% 機率抵銷該次傷害/, 4385: /龍族魔物獲得的經驗值 \+10%/,
    4386: /魔法傷害 -10%.*5% 機率在 2 秒內免疫魔法傷害/,
  })) assert.match(drops.texts[id], text);

  const result = await page.evaluate(async () => {
    const t = window.abyss, hero = t.st("lake"), game = t.world();
    game.state = "paused";
    game.spawn = () => {};
    const gear = {}, empty = {};
    for (const [slot, id] of Object.entries({ weapon: 1105, armor: 2303, shoes: 2404, accessory: 2605 })) {
      if (!t.Ae[id]) throw Error("Missing base item " + id);
      const item = gear[slot] = { ...t.Lh(id, t.ig(id, 4)), quality: 4, tier: 4, refine: 0, affixes: [] };
      empty[slot] = [...item.cards];
      hero.inventory.push(item);
      hero.equipped[slot === "accessory" ? "acc1" : slot] = item.uid;
    }
    const wear = (slot, id) => {
      hero.cards[id] = 1;
      gear[slot].cards = [...empty[slot]];
      const error = t.vb(hero, gear[slot].uid, 0, id);
      if (error) throw Error("Cannot socket " + id + ": " + error);
      game.loadout = t.yg(hero);
      game.recomputeStats();
      return { ...game.stats.ext };
    };
    const spawn = id => {
      for (const e of game.enemies) if (!e.dead) e.x = e.y = -9999;
      const mob = game.spawnEnemy(id, 1, false, { x: game.player.x + 60, y: game.player.y });
      mob.maxHp = mob.hp = 1e7;
      mob.speedMult = 0;
      return mob;
    };
    game.god = false;
    game.pickShieldUntil = 0;
    game.revivesUsed = 99;
    const hurt = (enemy, luck, magic, pure = false) => {
      Object.assign(game.stats, { flee: 0, armor: 0, def: 0, damageReduction: 0, maxHp: 5000 });
      game.hp = 5000;
      t.luck = luck;
      game.hurtPlayer(200, enemy, pure, magic);
      t.luck = 1;
      return 5000 - game.hp;
    };
    const base = hero.level && game.stats.maxHp;
    wear("shoes", 4378);
    const hp = game.stats.maxHp / base;
    const out = { hp };
    // Novus: ordinary attackers wander blind; bosses, magic and pure damage do not trigger it.
    wear("armor", 4383);
    out.blind = [["novus", .049, false], ["novus", .05, false], ["novus", 0, true], ["acidus", 0, false]].map(([id, luck, magic]) => {
      const mob = spawn(id);
      hurt(mob, luck, magic);
      return Math.round(Math.max(0, mob.blindUntil - game.time));
    });
    // Detardeurus: ten percent less magic, then two seconds of immunity.
    wear("armor", 4386);
    const mob = spawn("novus");
    out.magic = [hurt(mob, 1, true), hurt(mob, 1, false), hurt(mob, .049, true), hurt(mob, 1, true), hurt(mob, 1, false)];
    game.time += 2.01;
    out.after = hurt(mob, 1, true);
    game.time += .01;
    wear("armor", 4382);
    wear("accessory", 4384);
    out.breaker = [hurt(mob, .079, true), hurt(mob, .08, true), hurt(mob, 0, false)];
    game.god = true;
    wear("accessory", 4385);
    out.exp = ["ferus", "rybio"].map(id => Math.round(game.monsterCardExp(spawn(id)) * 100));
    wear("weapon", 4380);
    game.stats.critChance = 0;
    const damage = src => {
      const target = spawn("novus");
      Object.assign(game.stats, { critChance: 0, doubleChance: 0 });
      const before = target.hp;
      // Average out the random spread of single hits.
      for (let i = 0; i < 400; i++) game.damageEnemy(target, 1000, { src });
      return before - target.hp;
    };
    const ext = game.stats.ext.wizardFireDamage;
    out.fire = ["fire_pillar", "meteor_storm", "firebolt"].map(src => {
      game.stats.ext.wizardFireDamage = ext;
      const boosted = damage(src);
      game.stats.ext.wizardFireDamage = 0;
      return Math.round(boosted / damage(src) * 100);
    });
    return out;
  });
  console.log(JSON.stringify(result));
  assert.ok(result.hp > 1.06 && result.hp < 1.09, "HP x" + result.hp);
  assert.deepEqual(result.blind, [3, 0, 0, 0]);
  assert.deepEqual(result.magic, [180, 200, 0, 0, 200]);
  assert.equal(result.after, 180);
  assert.deepEqual(result.breaker, [0, 200, 200]);
  assert.deepEqual(result.exp, [110, 100]);
  [108, 108, 100].forEach((percent, i) => assert.ok(Math.abs(result.fire[i] - percent) <= 2, "fire spell " + i + ": " + result.fire[i]));
}
