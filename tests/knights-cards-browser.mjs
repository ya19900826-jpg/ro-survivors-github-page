import assert from "node:assert/strict";

const names = {
  4185: "飛行魔書卡片", 4133: "幽靈劍士卡片", 4187: "幽靈弓箭手卡片", 4136: "卡利斯格卡片",
  4253: "愛麗絲女僕卡片", 4303: "巨大白幽靈卡片", 4169: "迷幻之王卡片",
};

export async function verifyKnightsCards(page) {
  const drops = await page.evaluate(async () => {
    const t = window.knights;
    t.cl();
    const game = await t.enter(undefined, 0);
    const mobs = [...new Set(game.script.waves.flatMap(wave => wave.pool)), game.script.rareMob.id];
    const bosses = game.script.bosses.map(b => b.id);
    function kill(ids, easy, roll, collect = false) {
      game.setDifficulty({ ...t.An, easy });
      t.cardRoll = roll;
      return ids.flatMap(id => {
        const start = game.pickups.length;
        game.forceKill(game.spawnEnemy(id, 1, false, { x: game.player.x + 150, y: game.player.y }));
        return game.pickups.slice(start).filter(p => p.kind === "card").map(p => {
          if (collect) game.collect(p, undefined, true);
          p.dead = true;
          return [id, p.ref];
        });
      });
    }
    const easy = kill(mobs, 1, .00049);
    const misses = [...kill(mobs, 1, .0005), ...kill(bosses, 1, 0), ...kill(mobs, 0, .001), ...kill(bosses, 0, .01)];
    const all = [...kill(mobs, 0, .00099, true), ...kill(bosses, 0, .00999, true)];
    game.state = "paused";
    const cards = {};
    for (const [mob, id] of all) {
      const img = new Image();
      img.src = t.Ca(id);
      await img.decode();
      if (img.naturalWidth !== 300 || img.naturalHeight !== 400) throw Error("Invalid card art " + id);
      if (!t.sK().get(id)?.some(entry => entry.mob === mob)) throw Error("Missing source " + mob);
      for (const job of ["wizard", "knight", "hunter"]) {
        if (!(t.Wl(id, job) > 0)) throw Error("Missing card score " + id + " " + job);
      }
      cards[id] = t.jt(id);
    }
    const picked = game.snapshot().runCards;
    const hero = t.st("hall");
    const previous = { ...t.Pt().cards };
    t.Rw(hero, { stage: "gl_knt01", time: 600, kills: game.kills, win: false, mvps: [], level: 1,
      cards: picked, baseExp: 0, jobExp: 0, loot: [], eggs: [], killsBy: Object.fromEntries(game.killsBy) });
    const saved = t.st(hero.id);
    for (const id of new Set(picked)) {
      if (saved.cards[id] !== (previous[id] ?? 0) + picked.filter(v => v === id).length) throw Error("Lost card " + id);
    }
    return { all, easy, misses, cards, picked, illusionText: t.wn(t.Zt[4169].bonuses).join(" "),
      archerText: t.wn(t.Zt[4187].bonuses).join(" ") };
  });
  const mobs = { hall_rideword: 4185, raydric: 4133, raydric_archer: 4187, hall_khalitzburg: 4136, alice: 4253 };
  assert.deepEqual(Object.fromEntries(drops.all), { ...mobs, whisper_boss: 4303, mighty_raydric: 4133, dark_illusion: 4169 });
  assert.deepEqual(Object.fromEntries(drops.easy), mobs);
  assert.deepEqual(drops.misses, []);
  assert.deepEqual(drops.cards, names);
  assert.match(drops.archerText, /\+2 DEX/);
  assert.match(drops.archerText, /普攻速度 \+5%/);
  assert.match(drops.illusionText, /詠唱時間 -20%。搭配黑暗之王卡片時，最大 HP \+10%。/);
  assert.deepEqual(drops.picked, drops.all.map(([, id]) => id));

  const stats = await page.evaluate(async () => {
    const t = window.knights, hero = t.st("hall");
    t.cl();
    const gear = {};
    for (const [slot, id] of Object.entries({ weapon: 1105, garment: 2503, acc1: 2609, acc2: 2608, shield: 2104, head_top: 2255, shoes: 2404 })) {
      const item = gear[slot] = { ...t.Lh(id, t.ig(id, 4)), quality: 4, tier: 4, refine: 0, affixes: [] };
      hero.inventory.push(item);
      hero.equipped[slot] = item.uid;
    }
    const socket = (slot, index, id) => {
      const error = t.vb(hero, gear[slot].uid, index, id);
      if (error) throw Error("Cannot socket " + id + " in " + slot + ": " + error);
    };
    if (!t.vb(hero, gear.shield.uid, 0, 4133)) throw Error("Raydric in the wrong slot");
    socket("garment", 0, 4133);
    socket("shield", 0, 4253);
    t.io(hero);
    t.cardRoll = 1;
    let game = await t.enter(undefined, 0);
    const spawn = id => game.spawnEnemy(id, 1, false, { x: game.player.x + 150, y: game.player.y });
    const normal = spawn("raydric"), boss = spawn("mighty_raydric"), neutral = spawn("hall_rideword");
    game.god = false;
    game.pickShieldUntil = 0;
    Object.assign(game.stats, { armor: 0, def: 0, damageReduction: 0, flee: 0 });
    function receive(enemy, pure = false, magic = false) {
      game.hp = game.stats.maxHp;
      game.hurtPlayer(100, enemy, pure, magic);
      return game.stats.maxHp - game.hp;
    }
    const taken = [receive(boss), receive(normal), receive(boss, true), receive(boss, false, true), receive(undefined)];
    const neutralGuard = [game.monsterCardResistance(neutral), game.monsterCardResistance(normal)];
    game.god = true;
    // Check actual attack intervals independently of skill cooldowns and cast times.
    const timing = () => {
      game.loadout = t.yg(hero);
      game.recomputeStats();
      const basic = game.weapons.find(w => w.id === game.basicAttack);
      return { dex: game.stats.dex, previewDex: t.K5(hero).dex, interval: basic.finalCooldown(game),
        skill: t.we.firebolt.create().finalCooldown(game) };
    };
    const empty = timing();
    socket("acc1", 0, 4187);
    const single = timing();
    t.io(hero);
    // An old run may contain a pending pickup and time left on the retired buff.
    const save = JSON.parse(JSON.stringify(game.snapshot()));
    save.grudgeLeft = 45;
    save.pickups.push({ kind: "grudge", x: game.player.x, y: game.player.y, ref: 12030, quality: -1 });
    t.cl();
    game = await t.enter(save, 0);
    if (game.pickups.some(p => p.kind === "grudge") || game.buffValue("grudge") ||
        "grudgeLeft" in game.snapshot()) throw Error("Retired pickup persisted on resume");
    const resumed = { dex: game.stats.dex, speed: game.stats.ext.basicAttackSpeed };
    // Doppelganger is unique, but each Raydric Archer still adds its full bonus.
    hero.cards[4142] = 2;
    socket("weapon", 0, 4142);
    const singleWithDoppel = timing();
    hero.cards[4187] = 1;
    socket("acc2", 0, 4187);
    const doubleWithDoppel = timing();
    socket("weapon", 1, 4142);
    const duplicateDoppel = timing();
    t.removeCard(hero, gear.weapon.uid, 0);
    const remainingDoppel = timing();
    t.removeCard(hero, gear.weapon.uid, 1);
    const double = timing();

    // Compare against identical equipment with empty slots, including the actual cast timer.
    const measure = () => {
      game.loadout = t.yg(hero);
      game.recomputeStats();
      const spell = t.we.firebolt.create();
      return { hp: game.stats.maxHp, preview: t.K5(hero).maxHp,
        cast: spell.finalCastTime(game), cooldown: spell.finalCooldown(game) };
    };
    const base = measure();
    socket("head_top", 0, 4169);
    const illusion = measure();
    hero.cards[4168] = 1;
    socket("shoes", 0, 4168);
    const both = measure();
    const thresholds = [];
    for (const points of [79, 80]) {
      Object.assign(hero.stats, { str: points, vit: points, luk: points });
      gear.garment.cards[1] = null;
      const old = t.K5(hero);
      gear.garment.cards[1] = 4303;
      const now = t.K5(hero);
      thresholds.push([Math.round(now.atk - old.atk), Math.round((now.flee - old.flee) * 100),
        Math.round((now.critChance - old.critChance) * 100), Math.round((now.maxHp / old.maxHp - 1) * 100)]);
    }
    return { taken, neutralGuard, empty, single, resumed, double, base, illusion, both, thresholds,
      singleWithDoppel, doubleWithDoppel, duplicateDoppel, remainingDoppel };
  });
  assert.deepEqual(stats.taken, [60, 140, 100, 100, 100]);
  assert.deepEqual(stats.neutralGuard, [.2, 0]);
  for (const [row, copies, speed] of [
    [stats.single, 1, .05], [stats.double, 2, .10],
    [stats.singleWithDoppel, 1, .25], [stats.doubleWithDoppel, 2, .30],
  ]) {
    assert.equal(row.dex - stats.empty.dex, 2 * copies);
    assert.equal(row.previewDex - stats.empty.previewDex, 2 * copies);
    assert.ok(Math.abs(stats.empty.interval / row.interval - (1 + speed)) < 1e-6);
    assert.equal(row.skill, stats.empty.skill);
  }
  assert.deepEqual(stats.duplicateDoppel, stats.doubleWithDoppel);
  assert.deepEqual(stats.remainingDoppel, stats.doubleWithDoppel);
  assert.deepEqual(stats.resumed, { dex: stats.single.dex, speed: .05 });
  assert.deepEqual(stats.thresholds, [[0, 2, 0, 0], [20, 2, 3, 3]]);
  assert.equal(stats.illusion.hp, stats.base.hp);
  assert.equal(stats.illusion.preview, stats.base.preview);
  assert.ok(Math.abs(stats.both.hp - stats.base.hp * 1.10) <= 1);
  assert.ok(Math.abs(stats.both.preview - stats.base.preview * 1.10) <= 1);
  for (const row of [stats.illusion, stats.both]) {
    assert.ok(Math.abs(row.cast / stats.base.cast - .80) < 1e-6);
    assert.equal(row.cooldown, stats.base.cooldown);
  }
}
