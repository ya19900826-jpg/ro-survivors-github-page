import assert from "node:assert/strict";

// Use the game's shared monster registry for existing drops, too. That catches
// accidental overwrites when registering new cards for a stage.
const stages = {
  labyrinth: {
    mobs: { stem_worm: 4224, side_winder: 4117, hunter_fly: 4115, mantis: 4079, killer_mantis: 4301, baphomet_jr: 4129 },
    bosses: { vagabond_wolf: 4183, ghostring: 4047, baphomet: 4147 },
    slots: { weapon: [4115, 4117], armor: [4301], garment: [4129], acc1: [4079], acc2: [4224] },
    names: { 4079: "螳螂卡片", 4115: "赤蒼蠅卡片", 4117: "黑蛇卡片", 4129: "小巴風特卡片", 4224: "灰森靈卡片", 4301: "狂暴螳螂卡片" },
  },
  orc_village: {
    mobs: { orc_warrior: 4066, orc_skeleton: 4085, orc_lady: 4255, orc_archer: 4256, orc_baby: 4375 },
    bosses: { high_orc: 4322, goblin_leader: 4155, orc_hero: 4143 },
    slots: { weapon: [4255], acc1: [4256], garment: [4375], shield: [4322] },
    names: { 4255: "獸人女戰士卡片", 4256: "獸人弓箭手卡片", 4375: "獸人寶寶卡片", 4322: "獸人戰士長卡片" },
  },
  geffen_dungeon: {
    mobs: { geffen_whisper: 4102, geffen_hunter_fly: 4115, geffen_ghoul: 4110,
      marionette: 4113, deviruchi: 4122, nightmare: 4127 },
    bosses: { nightmare_lord: 4166, mighty_deviruchi: 4204, doppelganger: 4142 },
    slots: { head_top: [4122], armor: [4166], garment: [4113], shoes: [4204], weapon: [4142] },
    names: { 4113: "傀儡娃娃卡片", 4122: "小惡魔卡片", 4127: "夢魘卡片", 4166: "七彩夢魘卡片",
      4204: "狂暴小惡魔卡片", 4142: "死靈卡片" },
  },
  glast_heim: {
    mobs: { skeleton: 4025, skel_soldier: 4086, skel_archer: 4094, zombie: 4038, whisper: 4102,
      ghoul: 4110, wraith: 4190, khalitzburg: 4136 },
    bosses: { abysmal_knight: 4140, skeleton_general: 4221, dark_lord: 4168 },
    slots: { head_top: [4110], acc1: [4190], shield: [4136], weapon: [4140] },
    names: { 4110: "食屍鬼卡片", 4190: "惡靈卡片", 4136: "卡利斯格卡片", 4140: "深淵騎士卡片" },
  },
};

export async function verifyCardScores(page) {
  const result = await page.evaluate(() => {
    const t = window.__roTest;
    const cards = Object.values(t.Zt).filter(card => card.bonuses.length);
    const jobs = [...t.Wt, ...t.za].map(job => job.id);
    for (const job of jobs) for (const card of cards) {
      const score = t.cardScore(card.id, job);
      if (!Number.isInteger(score) || score <= 0 || score !== t.cardScore(card, job))
        throw Error(`Invalid score for ${card.id} on ${job}: ${score}`);
    }
    // Compare the inventory score with what the same card adds to a worn item.
    function equipped(job, itemId, slot, id, vit = 1) {
      const item = { ...t.Lh(itemId, 1), quality: 4, tier: 3, refine: 0, affixes: [] };
      const c = { ...t.OI(job), job, inventory: [item], equipped: { [slot]: item.uid } };
      c.stats.vit = vit;
      const base = t.gearScore(c), regen = t.equippedStats(c).regen;
      item.cards[0] = id;
      return { base, total: t.gearScore(c), score: t.cardScore(id, job),
        regen: t.equippedStats(c).regen - regen };
    }
    const fakeRegen = value => ({ apply(stats) { stats.regen += value; } });
    const split = t.cardScore({ bonuses: [fakeRegen(4), fakeRegen(6)] }, "knight");
    return {
      cards: cards.length, jobs: jobs.length, split,
      ghoul: [1, 80].map(vit => equipped("knight", 2255, "head_top", 4110, vit)),
      geffen: [[4113, 2503, "garment"], [4122, 2255, "head_top"], [4127, 2255, "head_top"],
        [4166, 2303, "armor"], [4204, 2404, "shoes"], [4142, 1105, "weapon"]]
        .map(([id, item, slot]) => equipped("knight", item, slot, id)),
      maya: equipped("knight", 2104, "shield", 4146),
      meteor: equipped("knight", 2404, "shoes", 4168),
      bleed: [1, 80].map(vit => equipped("knight", 2303, "armor", 4301, vit)),
      abyss: equipped("knight", 1105, "weapon", 4140),
      bow: equipped("hunter", 1708, "weapon", 4117),
      str: ["knight", "hunter", "wizard"].map(job => t.cardScore(4079, job)),
      zombie: t.cardScore(4038, "knight"), jewel: t.jewelScore("b.regen.3", "knight"),
    };
  });
  assert.ok(result.cards > 100 && result.jobs > 20);
  for (const row of result.ghoul) {
    assert.equal(row.score, 17);
    assert.equal(row.total - row.base, row.score);
    assert.equal(row.regen, 5);
  }
  for (const row of result.geffen) {
    assert.ok(row.score > 0);
    assert.equal(row.total - row.base, row.score);
  }
  assert.equal(result.geffen[4].score, 11, "Mini Demon applies to every race");
  assert.equal(result.split, 14);
  assert.equal(result.maya.total - result.maya.base, result.maya.score);
  assert.equal(result.meteor.score, 35);
  assert.equal(result.meteor.total - result.meteor.base, result.meteor.score);
  for (const row of result.bleed) {
    assert.equal(row.score, 16);
    assert.equal(row.total - row.base, row.score);
  }
  assert.equal(result.zombie, 7);
  assert.equal(result.jewel, 12);
  assert.equal(result.abyss.total - result.abyss.base, result.abyss.score);
  assert.ok(Math.abs(result.bow.total - result.bow.base - 1.6 * result.bow.score) < 1);
  assert.deepEqual(result.str, [9, 3, 1]);
  return result;
}

export async function verifyMonsterCards(page, stage) {
  const fixture = stages[stage];
  const result = await page.evaluate(async ({ stage, slots, names }) => {
    const t = window.__roTest, language = t.settings.lang;
    const hero = t.make("knight", stage + "-card-test");
    const geffen = stage === "geffen_dungeon", tier = geffen ? 4 : 3;
    if (geffen || stage === "glast_heim") Object.assign(hero, { glastRescued: true, advancedJob: "lord_knight" });
    await t.start(hero, undefined, t.An, stage);
    const game = t.getWorld();
    await game.world3d.whenReady();
    const spawn = id => game.spawnEnemy(id, 1, false, { x: game.player.x + 70, y: game.player.y });
    const monsters = [...new Set(game.script.waves.flatMap(wave => wave.pool))];
    const bosses = game.script.bosses.map(b => b.id);
    function kill(id) {
      const start = game.pickups.length;
      game.forceKill(spawn(id));
      return game.pickups.slice(start);
    }
    function dropsAt(ids, easy, roll, collect = false) {
      game.setDifficulty({ ...t.An, easy });
      window.__roCardDropRoll = roll;
      return ids.flatMap(id => kill(id).filter(drop => drop.kind === "card").map(drop => {
        if (collect) {
          game.collect(drop, undefined, true);
          drop.dead = true;
        }
        return [id, drop.ref];
      }));
    }
    try {
      t.settings.lang = "zh-TW";
      const easy = dropsAt(monsters, 1, .00049);
      const misses = [...dropsAt(monsters, 1, .0005), ...dropsAt(bosses, 1, 0),
        ...dropsAt(monsters, 0, .001), ...dropsAt(bosses, 0, .01)];
      const drops = [...dropsAt(monsters, 0, .00099, true), ...dropsAt(bosses, 0, .00999, true)];
      const picked = game.snapshot().runCards;
      const cards = await Promise.all(drops.filter(([, id]) => names[id]).map(async ([monster, id]) => {
        const image = new Image();
        image.src = t.cardImage(id);
        await image.decode();
        const card = t.Zt[id];
        if (card.monster !== monster || card.tier !== tier || image.naturalWidth !== 300 || image.naturalHeight !== 400)
          throw Error("Invalid monster card " + id);
        return [id, t.cardName(id)];
      }));
      const previous = t.Pt().cards;
      t.Rw(hero, { stage, time: 60, kills: game.kills, level: 1, win: false, mvps: [],
        cards: picked, loot: [], eggs: [], baseExp: 0, jobExp: 0, killsBy: Object.fromEntries(game.killsBy) });
      const c = t.st(hero.id);
      if (geffen) {
        for (const [id, original] of [[4102, "whisper"], [4115, "hunter_fly"], [4110, "ghoul"]]) {
          if (t.Zt[id].monster !== original || c.cards[id] !== (previous[id] ?? 0) + 1)
            throw Error("Did not add Geffen drop to the original card stack " + id);
        }
      }
      const gear = { shoes: 2404, weapon: 1105, armor: 2303, garment: 2503, acc1: 2609, acc2: 2608, head_top: 2255, shield: 2104 };
      for (const slot of Object.keys(slots)) {
        const id = gear[slot];
        const item = { ...t.Lh(id, t.ig(id, 4)), quality: 4, tier, refine: 0, affixes: [] };
        c.inventory.push(item);
        c.equipped[slot] = item.uid;
      }
      game.loadout = t.yg(c);
      game.recomputeStats();
      const before = game.stats;
      const timing = () => {
        const basic = game.weapons.find(w => w.id === game.basicAttack), skill = t.we.firebolt.create();
        // Keep one target in range and count successful swings on the normal update path.
        const target = spawn("deviruchi");
        target.hp = target.maxHp = 1e6;
        game.rebuildGrid();
        basic.timer = 0;
        const swings = [];
        for (let frame = 0; frame < 200 && swings.length < 3; frame++) {
          const count = basic.casts;
          basic.update(1 / 60, game);
          if (basic.casts > count) swings.push(frame);
        }
        if (swings.length !== 3) throw Error("Failed to land three basic attacks: " + swings);
        return [basic.cdTotal, swings[2] - swings[1], skill.finalCooldown(game), skill.finalCastTime(game)];
      };
      // Compare the same kills before and after socketing. Keep the EXP inputs
      // small so no level change can affect a subsequent sample.
      function killExp() {
        return ["deviruchi", "lunatic", "nightmare_lord", "doppelganger"].flatMap(id =>
          [false, true].map(shared => {
            const enemy = spawn(id === "lunatic" ? "deviruchi" : id), xp = game.charExp;
            enemy.def = { ...enemy.def, id, level: 60, exp: 10 };
            const base = xp.base, job = xp.job;
            if (shared) game.payKill(enemy);
            else game.forceKill(enemy);
            return [xp.base - base, xp.job - job];
          }));
      }
      const originalTiming = geffen && timing();
      const baselineExp = geffen && killExp();
      const wrongCard = geffen ? 4127 : slots.acc1[0];
      if (!t.socketCard(c, c.equipped.weapon, 0, wrongCard)) throw Error("Weapon accepted incompatible card");
      for (const [slot, ids] of Object.entries(slots)) {
        ids.forEach((id, index) => {
          const error = t.socketCard(c, c.equipped[slot], index, id);
          if (error) throw Error(id + ": " + error);
        });
      }
      t.io(c);
      game.loadout = t.yg(t.st(c.id));
      game.recomputeStats();
      const stats = game.stats;
      const common = { easy, misses, drops, cards, picked };
      if (geffen) {
        const result = { ...common, originalTiming, timing: timing(),
          str: stats.str - before.str, flee: stats.flee - before.flee };
        game.applyDarkLordSilence(3);
        result.silence = game.buffs.get("silence").total;
        game.buffs.delete("silence");
        game.god = false;
        game.pickShieldUntil = 0;
        game.hitElementMult = () => 1;
        function receive(target, roll, pure = false) {
          window.__roCurseRoll = roll;
          Object.assign(game.stats, { armor: 0, def: 0, flee: 0, damageReduction: 0 });
          game.hp = game.stats.maxHp;
          game.hurtPlayer(100, target, pure);
          return game.stats.maxHp - game.hp;
        }
        const ghost = spawn("marionette"), brute = spawn("geffen_hunter_fly"), demon = spawn("deviruchi");
        brute.def = t.Xe.lunatic;
        result.incoming = [receive(ghost, 1), receive(ghost, 0, true), receive(brute, 1), receive(demon, 1)];
        result.trueDamageCurse = [ghost.markSum(game.time), ghost.slowUntil - game.time];
        receive(undefined, 0, true); // Environmental damage has no attacker to curse.
        result.exp = killExp().map((pair, i) => pair.map((amount, j) => amount / baselineExp[i][j]));
        const runExp = game.exp;
        game.collect({ kind: "gem_blue", value: 1 }, undefined, true);
        result.gemGain = game.exp - runExp;
        result.normalGemGain = before.expMult;
        // 100 minus 20 armor, then 25% reduction = 60. Apply the drawback once.
        window.__roCurseRoll = 1;
        Object.assign(game.stats, { armor: 20, damageReduction: .25 });
        game.hp = game.stats.maxHp;
        game.hurtPlayer(100, demon);
        result.afterDefense = game.stats.maxHp - game.hp;
        function curse(roll) {
          const enemy = spawn("deviruchi");
          receive(enemy, roll);
          return enemy.markSum(game.time);
        }
        result.withoutNightmare = [curse(.05999), curse(.06)];
        // Swap headgear cards through the actual socket and save path.
        const saved = t.st(c.id);
        const error = t.socketCard(saved, saved.equipped.head_top, 0, 4127);
        if (error) throw Error(error);
        t.io(saved);
        game.loadout = t.yg(t.st(c.id));
        game.recomputeStats();
        result.agi = game.stats.agi - before.agi;
        game.applyDarkLordSilence(3);
        result.noSilenceResist = game.buffs.get("silence").total;
        game.buffs.delete("silence");
        game.addBuff("slow", .5, 2);
        result.slow = game.buffs.get("slow").total;
        game.addBuff("slow", .5, 2, "brace");
        result.selfSlow = game.buffs.get("slow").total;
        result.withNightmare = [curse(.05999), curse(.06)];
        game.god = true;
        receive(demon, 0);
        if (demon.markSum(game.time) || demon.slowUntil > game.time) throw Error("Invulnerability applied curse");
        game.god = false;
        demon.hp = demon.maxHp = 10000;
        function hit() {
          const hp = demon.hp;
          game.damageEnemy(demon, 100, { final: true, src: game.basicAttack });
          return hp - demon.hp;
        }
        result.outgoing = [hit()];
        receive(demon, 0);
        result.outgoing.push(hit());
        game.time += 2;
        receive(demon, 0);
        result.duration = [demon.markUntil - game.time, demon.slowUntil - game.time];
        game.time += 2.5;
        result.outgoing.push(hit());
        game.time += 1.5;
        result.outgoing.push(hit());
        // The card refreshes the same vulnerability as Napalm Vulcan, keeping the stronger mark.
        game.applyStatus(demon, { src: "napalm", mark: .2, markTime: 4 });
        receive(demon, 0);
        result.outgoing.push(hit());
        game.applyStatus(demon, { src: "napalm", mark: .3, markTime: 4 });
        receive(demon, 0);
        result.outgoing.push(hit());

        // Move one monster at a time, clear of the crowd and without boss skill casts.
        result.curseMovement = ["deviruchi", "nightmare_lord", "doppelganger"].map(id => {
          const target = spawn(id), others = game.enemies;
          const start = game.time;
          game.enemies = [target];
          game.bossBrains.delete(target);
          function distance() {
            target.x = game.player.x + 88;
            target.y = game.player.y;
            target.kx = target.ky = 0;
            target.setState("move");
            const x = target.x;
            game.updateEnemies(.05, 50);
            return x - target.x;
          }
          try {
            const base = distance();
            if (base <= 0) throw Error("No baseline movement for " + id);
            receive(target, 0);
            return [0, 2, 4].map(elapsed => {
              game.time = start + elapsed;
              return [Number((distance() / base).toFixed(4)), target.markSum(game.time)];
            });
          } finally {
            game.enemies = others;
            game.time = start;
          }
        });
        // Exercise the actual miss path with the socketed card and native Mirror Image.
        const attacker = spawn("deviruchi"), boss = spawn("doppelganger");
        game.rebuildGrid();
        const ninja = t.we.mirror_image.create();
        const player = game.player;
        const dodge = () => game.hurtPlayer(10, attacker);
        const check = (pass, msg) => { if (!pass) throw Error("Marionette: " + msg); };
        game.hp = Math.floor(game.stats.maxHp / 2);
        game.stats.flee = 1;
        game.hurtPlayer(5, attacker, true);
        check(!player.mirrorDecoy, "true damage triggered a clone");
        const hp = game.hp, start = game.time;
        dodge();
        const decoy = player.mirrorDecoy;
        check(game.hp === hp && decoy?.hp === game.stats.maxHp, "expected a full-health clone on dodge");
        check(game.chaseTarget(attacker) === decoy && game.chaseTarget(boss) === player, "incorrect targets");
        check(!ninja.fire(game), "Ninja skill replaced card clone");
        game.time = start + 1;
        game.updateFxList(1000);
        dodge();
        check(player.mirrorDecoy === decoy && game.fx.filter(f => f.decoy && !f.decoy.dead).length === 1, "duplicate clones");
        check(game.snapshot().marionetteLeft === 7, "wrong remaining cooldown in save");
        game.time = start + 2;
        game.updateFxList(1000);
        check(!player.mirrorDecoy && game.chaseTarget(attacker) === player, "clone did not expire");
        game.time = start + 7.99;
        dodge();
        check(!player.mirrorDecoy, "cooldown ended before 8 s");
        game.time = start + 8;
        dodge();
        check(player.mirrorDecoy && player.mirrorDecoy !== decoy, "no second clone at 8 s");
        player.mirrorDecoy.hit(game.stats.maxHp);
        game.updateFxList(300);
        game.time = start + 16;
        check(ninja.fire(game), "could not cast Ninja skill");
        const active = player.mirrorDecoy;
        dodge();
        check(active && player.mirrorDecoy === active, "card replaced Ninja clone");
        active.hit(active.maxHp);
        dodge();
        check(player.mirrorDecoy && player.mirrorDecoy !== active, "blocked dodge spent cooldown");
        return result;
      }
      function gems(id, roll) {
        window.__roExtraGemRoll = roll;
        return kill(id).filter(p => p.kind.startsWith("gem_")).length;
      }
      if (stage !== "labyrinth") {
        const orcs = stage === "orc_village";
        const gemCounts = orcs ? [gems("orc_archer", .0999), gems("orc_skeleton", 0)] : [gems("wraith", 0)];
        const armor = stats.armor - before.armor, flee = stats.flee - before.flee;
        // Isolate the new card multipliers from equipment and boss scaling.
        game.hitElementMult = () => 1;
        if (!orcs) {
          const enemy = spawn("ghoul");
          enemy.hp = enemy.maxHp = 10000;
          game.damageEnemy(enemy, 300, { src: "atk_sword", final: true, bleed: 1 });
          game.ignite(enemy, 300, "firebolt", false, 3);
          game.applyStatus(enemy, { poison: 100, power: 1, poisonX: 1 });
          common.dot = [enemy.bleedDps, enemy.burnDps, enemy.poisonDps / game.damageMultiplier()];
          common.regen = stats.regen - before.regen;
        }
        function dealt(id, src) {
          const target = spawn(id);
          target.hp = target.maxHp = 10000;
          game.damageEnemy(target, 100, { final: true, bossTaken: true, src });
          return 10000 - target.hp;
        }
        const damage = orcs
          ? [dealt("orc_lady", "atk_sword"), dealt("orc_skeleton", "firebolt"), dealt("high_orc", "atk_sword"),
             dealt("orc_hero", "atk_sword"), dealt("goblin_leader", "atk_sword")]
          : [dealt("ghoul", "atk_sword"), dealt("abysmal_knight", "atk_sword"), dealt("dark_lord", "atk_bow"),
             dealt("dark_lord", "firebolt")];
        Object.assign(stats, { armor: 0, def: 0, flee: 0, damageReduction: 0 });
        game.god = false;
        game.pickShieldUntil = 0;
        function receive(id, distance, pure = false) {
          const enemy = spawn(orcs ? "orc_lady" : "ghoul");
          // Exercise different attacker elements without requiring cross-stage sprites.
          enemy.def = t.Xe[id];
          enemy.x = game.player.x + distance;
          enemy.y = game.player.y;
          game.hp = stats.maxHp;
          const hp = enemy.hp;
          game.hurtPlayer(100, enemy, pure);
          return [stats.maxHp - game.hp, hp - enemy.hp];
        }
        const taken = orcs
          ? [receive("orc_warrior", 5), receive("orc_archer", 200), receive("orc_warrior", 5, true), receive("lunatic", 200)]
          : [receive("cramp", 200), receive("dark_lord", 200), receive("ghoul", 200), receive("dark_lord", 200, true)];
        return { ...common, gemCounts, armor, flee, damage, taken };
      }
      const effects = [stats.str - before.str, stats.agi - before.agi, stats.critChance - before.critChance,
        stats.doubleChance - before.doubleChance, stats.extraGemChance - before.extraGemChance, stats.ext.hunterFlyChance,
        stats.ext.killerMantisChance].map(n => Number(n.toFixed(5)));

      // After checking the actual chances, make each proc deterministic.
      const gemCounts = [gems("side_winder", .0999), gems("mantis", .0999), gems("stem_worm", .1)];
      const target = spawn("mantis");
      target.hp = target.maxHp = 10000;
      stats.ext.hunterFlyChance = 1;
      game.hp = 50;
      const hit = amount => game.damageEnemy(target, amount, { final: true, src: game.basicAttack });
      hit(20);
      const healed = game.hp - 50;
      hit(1000);
      const totalHeal = game.hp - 50, cap = stats.maxHp * .03;

      stats.ext.killerMantisChance = 1;
      stats.flee = 0;
      game.pickShieldUntil = 0;
      game.god = true;
      game.hurtPlayer(10, target);
      const immune = !target.bleedDps;
      game.god = false;
      const hp = game.hp;
      game.hurtPlayer(10, target);
      const lost = hp - game.hp, duration = target.bleedUntil - game.time;
      const dps = target.bleedDps, enemyHp = target.hp, maxHp = stats.maxHp;
      game.updateEnemies(.5, 500);
      const tick = enemyHp - target.hp;
      // A different hit at lower HP must still scale from the player's full HP.
      stats.dotDmg = .25;
      game.hurtPlayer(18, target);
      const boostedDps = target.bleedDps;

      // Keep the Stem Worm in acc2 and fill both accessories through the save path.
      const saved = t.st(c.id);
      saved.cards[4224] = (saved.cards[4224] ?? 0) + 3;
      for (const [slot, index] of [["acc1", 0], ["acc1", 1], ["acc2", 1]]) {
        const error = t.socketCard(saved, saved.equipped[slot], index, 4224);
        if (error) throw Error(error);
      }
      t.io(saved);
      game.loadout = t.yg(t.st(c.id));
      game.recomputeStats();
      common.fourStemWorms = {
        chance: game.stats.extraGemChance,
        gems: [gems("mantis", .3999), gems("mantis", .4), gems("vagabond_wolf", 0)],
      };
      return { ...common, effects, gemCounts, healed, totalHeal, cap, immune, lost, maxHp, dps, duration, tick, boostedDps };
    } finally {
      t.settings.lang = language;
      delete window.__roCardDropRoll;
      delete window.__roCurseRoll;
      delete window.__roExtraGemRoll;
      t.close();
    }
  }, { stage, slots: fixture.slots, names: fixture.names });
  assert.deepEqual(Object.fromEntries(result.easy), fixture.mobs);
  assert.deepEqual(result.misses, []);
  assert.deepEqual(Object.fromEntries(result.drops), { ...fixture.mobs, ...fixture.bosses });
  assert.equal(result.drops.length, Object.keys(fixture.mobs).length + Object.keys(fixture.bosses).length);
  assert.deepEqual(result.picked, result.drops.map(([, id]) => id));
  assert.deepEqual(Object.fromEntries(result.cards), fixture.names);
  if (stage === "geffen_dungeon") {
    assert.equal(result.str, 1);
    assert.equal(result.agi, 1);
    assert.ok(Math.abs(result.flee - .03) < .00001);
    assert.deepEqual(result.incoming, [110, 110, 110, 110]);
    assert.equal(result.afterDefense, 66);
    assert.ok(Math.abs(result.gemGain - result.normalGemGain) < .00001);
    assert.deepEqual([result.silence, result.noSilenceResist, result.slow, result.selfSlow], [1.5, 3, 1, 2]);
    assert.deepEqual(result.trueDamageCurse, [.25, 4]);
    assert.deepEqual(result.withoutNightmare, [.25, 0]);
    assert.deepEqual(result.withNightmare, result.withoutNightmare, "Nightmare must not change the curse chance");
    assert.deepEqual(result.duration, [4, 4]);
    assert.deepEqual(result.outgoing, [100, 125, 125, 100, 125, 130]);
    const normal = [[.5, .25], [.5, .25], [1, 0]];
    const boss = [[.5, .25], [1, .25], [1, 0]];
    assert.deepEqual(result.curseMovement, [normal, boss, boss]);
    for (const rate of result.exp.flat()) assert.ok(Math.abs(rate - 1.2) < .00001);
    assert.ok(result.originalTiming[0] > 0);
    assert.ok(Math.abs(result.originalTiming[0] / result.timing[0] - 1.20) < .00001);
    assert.ok(result.timing[1] < result.originalTiming[1]);
    for (const [interval, frames] of [result.timing, result.originalTiming])
      assert.ok(Math.abs(frames - interval * 60) <= 1);
    assert.deepEqual(result.originalTiming.slice(2), result.timing.slice(2));
  } else if (stage === "labyrinth") {
    assert.deepEqual(result.gemCounts, [2, 2, 1]);
    assert.deepEqual(result.fourStemWorms, { chance: .4, gems: [2, 1, 12] });
    assert.deepEqual(result.effects, [3, 3, .01, .03, .1, .02, .1]);
    assert.equal(result.healed, 2);
    assert.ok(Math.abs(result.totalHeal - result.cap) < 1e-6);
    assert.ok(result.immune && result.lost > 0);
    assert.equal(result.dps, result.maxHp);
    assert.equal(result.boostedDps, result.maxHp * 1.25);
    assert.equal(result.duration, 3);
    assert.equal(result.tick, Math.round(result.dps / 2));
  } else {
    assert.equal(result.armor, 1);
    if (stage === "orc_village") {
      assert.deepEqual(result.gemCounts, [2, 1]);
      assert.ok(Math.abs(result.flee - .02) < .00001);
      assert.deepEqual(result.damage, [130, 130, 130, 100, 100]);
      assert.deepEqual(result.taken, [[100, 5], [100, 0], [100, 0], [90, 0]]);
    } else {
      assert.deepEqual(result.gemCounts, [1]);
      assert.ok(Math.abs(result.regen - 5) < .00001);
      for (const dps of result.dot) assert.ok(Math.abs(dps - 120) < .00001);
      assert.deepEqual(result.damage, [100, 125, 125, 100]);
      assert.deepEqual(result.taken, [[100, 0], [70, 0], [100, 0], [100, 0]]);
    }
  }
  return result;
}
