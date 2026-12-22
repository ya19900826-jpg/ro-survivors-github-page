import assert from "node:assert/strict";

const names = {
  4194: "瑞比歐卡片", 4222: "邪骸戰俘卡片", 4268: "邪惡使者卡片", 4275: "腐屍戰俘卡片",
  4277: "艾斯恩魔女卡片", 4329: "阿修羅狂戰士卡片",
};
const mobs = { skel_prisoner: 4222, zombie_prisoner: 4275, injustice: 4268, rybio: 4194, phendark: 4329 };
const bosses = { rybio_boss: 4194, injustice_boss: 4268, zealotus: 4277 };

export async function verifyPrisonCards(page, output) {
  const drops = await page.evaluate(async ({ mobs, bosses }) => {
    const t = window.prison;
    t.cl();
    const game = await t.enter();
    function kill(ids, easy, roll) {
      game.setDifficulty({ ...t.An, easy });
      t.cardRoll = roll;
      return ids.flatMap(id => {
        const start = game.pickups.length;
        game.forceKill(game.spawnEnemy(id, 1, false, { x: game.player.x + 150, y: game.player.y }));
        return game.pickups.slice(start).filter(p => p.kind === "card").map(p => { p.dead = true; return [id, p.ref]; });
      });
    }
    const normal = [...kill(mobs, 0, .00099), ...kill(bosses, 0, .00999)];
    const easy = kill(mobs, 1, .00049);
    const misses = [...kill(mobs, 0, .001), ...kill(bosses, 0, .01), ...kill(mobs, 1, .0005), ...kill(bosses, 1, 0)];
    t.cardRoll = 1;
    const cards = {}, texts = {};
    for (const [mob, id] of normal) {
      const img = new Image();
      img.src = t.Ca(id);
      await img.decode();
      if (img.naturalWidth !== 300 || img.naturalHeight !== 400) throw Error("Invalid card art " + id);
      if (!t.sK().get(id)?.some(entry => entry.mob === mob)) throw Error("Missing source " + mob);
      if (!(t.Wl(id, "knight") > 0)) throw Error("Missing card score " + id);
      cards[id] = t.jt(id);
      texts[id] = t.wn(t.Zt[id].bonuses).join(" ");
    }
    return { normal: Object.fromEntries(normal), easy: Object.fromEntries(easy), misses, cards, texts };
  }, { mobs: Object.keys(mobs), bosses: Object.keys(bosses) });
  assert.deepEqual(drops.normal, { ...mobs, ...bosses });
  assert.deepEqual(drops.easy, mobs);
  assert.deepEqual(drops.misses, []);
  assert.deepEqual(drops.cards, names);
  assert.match(drops.texts[4277], /\+2 LUK.*奧義箭亂舞和不諧和音的傷害 \+10%/);
  assert.match(drops.texts[4268], /8% 機率對該敵人施展 1 級音速投擲/);
  assert.match(drops.texts[4194], /3% 機率.*昏眩 2 秒.*77 時提高為 9%/);
  assert.match(drops.texts[4222], /3% 機率.*睡眠 3 秒/);
  assert.match(drops.texts[4275], /不死系.*\+10%/);
  assert.match(drops.texts[4329], /人類系魔物或玩家時，吸血 1%/);

  const result = await page.evaluate(async () => {
    const t = window.prison, hero = t.st("cells"), game = t.world();
    game.state = "paused";
    const gear = {};
    for (const [slot, id] of Object.entries({ weapon: 1105, armor: 2303, shield: 2104, shoes: 2404 })) {
      const item = gear[slot] = { ...t.Lh(id, t.ig(id, 4)), quality: 4, tier: 4, refine: 0, affixes: [] };
      hero.inventory.push(item);
      hero.equipped[slot] = item.uid;
    }
    const ext = {}, luk = [];
    const recompute = () => { game.loadout = t.yg(hero); game.recomputeStats(); return game.stats; };
    luk.push(recompute().luk);
    for (const [slot, id] of [["weapon", 4268], ["armor", 4194], ["shield", 4277], ["shoes", 4275]]) {
      hero.cards[id] = 1;
      const error = t.vb(hero, gear[slot].uid, 0, id);
      if (error) throw Error("Cannot socket " + id + ": " + error);
    }
    luk.push(recompute().luk);
    Object.assign(ext, game.stats.ext);

    // Drive each effect through the real combat code.
    const spawn = (id, dx = 60) => {
      for (const e of game.enemies) if (!e.dead) e.x = e.y = -9999;
      const mob = game.spawnEnemy(id, 1, false, { x: game.player.x + dx, y: game.player.y });
      mob.maxHp = mob.hp = 1e7;
      mob.speedMult = 0;
      return mob;
    };
    for (const w of game.weapons) w.timer = 1e9;
    game.spawn = () => {};
    const step = n => { game.state = "playing"; for (let i = 0; i < n; i++) { for (const w of game.weapons) w.timer = 1e9; game.tick(.05); } game.state = "paused"; };

    const log = [], damageEnemy = game.damageEnemy;
    game.damageEnemy = function (enemy, amount, hit) { log.push([hit.src, enemy]); return damageEnemy.call(this, enemy, amount, hit); };
    const sonic = {};
    for (const [key, src, dx] of [["melee", "atk_sword", 60], ["far", "double_strafe", 400], ["magic", "firebolt", 60]]) {
      const target = spawn("rybio", dx), other = game.spawnEnemy("rybio", 1, false, { x: game.player.x - 40, y: game.player.y });
      other.maxHp = other.hp = 1e7; other.speedMult = 0;
      game.sonicBlowReadyAt = 0;
      t.luck = 0;
      log.length = 0;
      game.damageEnemy(target, 40, { src });
      step(16);
      t.luck = 1;
      const slashes = log.filter(([s]) => s === "sonic_blow");
      sonic[key] = [slashes.length, slashes.every(([, e]) => e === target)];
      step(10);
    }
    game.damageEnemy = damageEnemy;

    game.god = false;
    game.pickShieldUntil = 0;
    const hurt = (enemy, pure, magic) => {
      Object.assign(game.stats, { flee: 0, armor: 0, def: 0, damageReduction: 0 });
      game.hp = game.stats.maxHp;
      t.luck = 0;
      game.hurtPlayer(20, enemy, pure, magic);
      t.luck = 1;
      return [enemy.stunUntil, enemy.sleepUntil].map(until => Math.max(0, Math.round((until - game.time) * 100) / 100));
    };
    const stun = [hurt(spawn("rybio")), hurt(spawn("rybio"), true), hurt(spawn("rybio"), false, true), hurt(spawn("rybio_boss"))];
    const dex = [];
    for (const points of [76, 77]) { hero.stats.dex = points; dex.push(Math.round(recompute().ext.counterStunChance * 100)); }

    hero.cards[4222] = 1;
    gear.armor.cards[0] = 4222;
    recompute();
    const sleeper = spawn("rybio");
    const sleep = [hurt(sleeper)];
    const x = sleeper.x;
    sleeper.speedMult = 1;
    step(10);
    sleep.push(sleeper.stopped(game.time), Math.abs(sleeper.x - x) < 1);
    game.god = true;
    // The sleep mark shows above the monster while it lasts.
    const mark = sleeper.overlays.get("sleep")?.visible === true;
    const cc = game.takeCC(sleeper);
    game.netCC(sleeper, 0, 0, 0, 0, 0, 0);
    game.damageEnemy(sleeper, 10, { src: "firebolt" });
    sleep.push(sleeper.stopped(game.time));
    const guest = spawn("rybio");
    game.netCC(guest, ...cc);
    const synced = guest.stopped(game.time), length = cc.length;
    guest.netX = guest.x; guest.netY = guest.y;
    game.netUpdate(guest, guest.x, guest.y, guest.hp - 100, 0, 0, true);
    const woken = !guest.stopped(game.time);

    const exp = ["skel_prisoner", "injustice", "phendark"].map(id => Math.round(game.monsterCardExp(spawn(id)) * 100));
    gear.weapon.cards[0] = 4329;
    recompute();
    game.stats.lifesteal = 0;
    const drained = (id, src) => {
      const mob = spawn(id);
      game.hp = 1; game.lifestealReset = 0;
      const before = mob.hp;
      game.damageEnemy(mob, 30, { src });
      return Math.round((game.hp - 1) / (before - mob.hp) * 1000) / 1000;
    };
    const drain = [drained("phendark", "atk_sword"), drained("phendark", "double_strafe"),
      drained("phendark", "firebolt"), drained("rybio", "atk_sword")];
    return { luk: luk[1] - luk[0], ext, sonic, stun, dex, sleep, mark, length, synced, woken, exp, drain };
  });
  assert.equal(result.luk, 2);
  assert.deepEqual(result.sonic, { melee: [8, true], far: [8, true], magic: [0, true] });
  assert.deepEqual(result.stun, [[2, 0], [0, 0], [0, 0], [0, 0]]);
  assert.deepEqual(result.dex, [3, 9]);
  assert.deepEqual(result.sleep, [[0, 3], true, true, false]);
  assert.deepEqual([result.mark, result.length, result.synced, result.woken], [true, 7, true, true]);
  assert.deepEqual(result.exp, [110, 110, 100]);
  assert.deepEqual(result.drain, [.01, 0, 0, 0]);

  await page.evaluate(async () => {
    const t = window.prison;
    t.cl();
    for (const id of ["gameover", "npc-dialog", "levelup"]) if (document.getElementById(id)) t.close(id);
    const game = await t.enter();
    game.gainExp = game.spawn = () => {};
    for (const [id, dx] of [["skel_prisoner", 90], ["rybio", -110]]) {
      const mob = game.spawnEnemy(id, 1, false, { x: game.player.x + dx, y: game.player.y });
      mob.maxHp = mob.hp = 1e7;
      mob.sleepUntil = game.time + 30;
    }
    for (const w of game.weapons) w.timer = 1e9;
    game.state = "playing";
    game.tick(.05);
    game.state = "paused";
  });
  // The first tick requests the mark's sheet. Then stop on a frame with every Z.
  await page.waitForResponse(r => r.url().includes("fx_sleep.png"), { timeout: 5000 }).catch(() => {});
  await page.waitForTimeout(300);
  const visible = await page.evaluate(() => {
    const game = window.prison.world();
    game.state = "playing";
    for (let i = 0; i < 48; i++) game.tick(.05);
    game.state = "paused";
    game.renderWorld();
    return game.enemies.filter(e => !e.dead && e.sleepUntil > game.time).map(e => {
      const mark = e.overlays.get("sleep");
      return mark.visible && mark.width > 20 && mark.height > 30;
    });
  });
  assert.deepEqual(visible, [true, true]);
  await page.screenshot({ path: output + "sleep.png" });
}
