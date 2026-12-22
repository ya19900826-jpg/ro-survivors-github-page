import {captureBossFury} from "./standalone-boss-fury.js";
import {summonPowerRow} from "./standalone-boss-summons.js";
import {FESTIVAL_BALLS, validPartyJewels} from "./standalone-party-protocol.js";

// Spawn rows are also used to rebuild the battlefield after reconnecting.
// Keep summon power at index 7. A negative burst time means phase one,
// zero means the boss is enraged and the invulnerable part has ended.
export function partySpawnExtras(game, enemy) {
  // The wave and its scaling are fixed when the host spawns a mob. A client
  // joining later can't recover those values from the current battle clock.
  // Send the damage before temporary totem / revenge buffs.
  if (game.script?.syncWaveStats && !enemy.def.boss && !enemy.def.t3)
    return [enemy.summonPower ?? 1, enemy.t3Dmg || enemy.damage, enemy.gemMult];
  if (!enemy.tierFury && !enemy.def.bossMelee) return summonPowerRow(enemy);
  const timers = captureBossFury(game, enemy);
  return [enemy.summonPower ?? 1, timers.furyLeft ?? -1, timers.frenzyCooldownLeft ?? 0,
    timers.frenzyLeft ?? 0, timers.meleeCooldown ?? 0];
}

export function restorePartyWaveStats(game, enemy, row) {
  if (!game.script?.syncWaveStats || enemy.def.boss || enemy.def.t3 || row?.length !== 10) return;
  const damage = row[8], gemMult = row[9];
  if (Number.isSafeInteger(damage) && damage > 0 && Number.isFinite(gemMult) && gemMult > 0) {
    enemy.damage = damage;
    enemy.gemMult = gemMult;
  }
}

export function partyBossTimers(row) {
  const [furyLeft, frenzyCooldownLeft, frenzyLeft, meleeCooldown] = row.slice(8);
  return {tierFury:furyLeft >= 0, furyLeft, frenzyCooldownLeft, frenzyLeft, meleeCooldown};
}

// A 2x client can land a large hit before the host has seen it. An older
// HP snapshot must not undo that hit and look like a burrow. A real refill
// raises the host's own bar or arrives while Maya is hidden underground.
export function mayaReplicaHp(enemy, hp, hidden) {
  const previous = enemy.wbHostHp ?? enemy.maxHp;
  enemy.wbHostHp = hp;
  if (hp > enemy.hp + enemy.maxHp * .1 && (hidden || hp > previous))
    return hp;
  return Math.min(enemy.hp, hp);
}

// Preserve locally dealt damage when a host snapshot arrives before sendHits.
// The original netHp baseline is otherwise overwritten by netUpdate.
export function capturePendingPartyDamage(enemy) {
  if (enemy.dead) return;
  const hp = Math.max(0, enemy.hp);
  const damage = Math.max(0, enemy.netHp - hp);
  enemy.partyPendingDamage = (enemy.partyPendingDamage ?? 0) + damage;
  enemy.netHp = hp;
}

export function takePendingPartyDamage(enemy) {
  const damage = Math.max(0, enemy.netHp - Math.max(0, enemy.hp));
  enemy.netHp -= damage;
  const pending = enemy.partyPendingDamage ?? 0;
  enemy.partyPendingDamage = 0;
  return pending + damage;
}

// One shared drop roll. Replace only the host's Stem Worm bonus with the
// party mean, using the same participants as the shared EXP multiplier.
export function partyExtraGemChance(stats, mates) {
  const own = stats.ext.stemWormChance ?? 0;
  let points = Math.round(own * 100), players = 1;
  for (const mate of mates.values()) {
    if (!mate.avatar.player) continue;
    points += mate.stemWormPct ?? 0;
    players++;
  }
  return stats.extraGemChance - own + points / (100 * players);
}

// Only advertise missing eggs from this expedition. A host's own collection
// must not block a roll for a teammate. Keep ownership separate from the
// per-run lock because the host sees the pickup before its receipt arrives.
export function createPartyEggs(game, pets) {
  const owned = new Set([...game.noEgg].map(id => pets[id]?.egg));
  const {waves, bosses, rare, rareMob} = game.script;
  const monsters = new Set([...waves.flatMap(w => w.pool), ...bosses.map(b => b.id), rare?.id, rareMob?.id]);
  const needed = [];
  for (const id of monsters) {
    const pet = pets[id];
    if (pet && !pet.from && !owned.has(pet.egg)) needed.push(pet.egg);
  }
  const dropped = new Set();
  return {
    needed, dropped,
    canDrop(egg) {
      if (dropped.has(egg)) return false;
      if (!owned.has(egg)) return true;
      for (const mate of game.coop.mates.values()) if (mate.needEggs?.includes(egg)) return true;
      return false;
    },
    accept(egg) {
      // A reconnect can replay the receipt without a ground pickup.
      dropped.add(egg);
      return !owned.has(egg) && !game.runEggs.includes(egg);
    },
  };
}

// The room echoes each pickup to the host too. A victory can happen in the
// very tick that sent it. Only confirmed receipts can enter the run inventory.
export function createSharedPartyLoot(game) {
  const received = new Set(), pending = new Set();
  let resume = null, timer, reconnecting = false;

  // The transport owns its reconnect deadline. Do not time out in the
  // background while it is still able to replay the room's receipts.
  function watchReceipts() {
    clearTimeout(timer);
    if (resume && !reconnecting) timer = setTimeout(drain, 25000);
  }

  function drain() {
    clearTimeout(timer);
    const done = resume;
    resume = null;
    pending.clear();
    done?.();
  }

  return {
    send(link, loot) {
      const sent = link.shareLoot?.(loot);
      // Meat has no end-of-run reward. A local transport
      // can also deliver a receipt synchronously, before shareLoot returns.
      if (sent && loot.kind !== "meat" && !received.has(loot.id)) pending.add(loot.id);
      return sent;
    },
    receive(loot) {
      if (!loot || received.has(loot.id)) return false;
      received.add(loot.id);
      // A pet owner still acknowledges the pickup so settlement can proceed.
      if (loot.kind !== "egg" || !game.partyEggs || game.partyEggs.accept(loot.ref))
        game.netGot(loot.kind,loot.value,loot.ref,loot.quality,{sharedPartyLoot:true},loot.src??"");
      if (pending.delete(loot.id) && !pending.size && resume) drain();
      return true;
    },
    connection(status) {
      if (status === "fatal") return drain();
      reconnecting = status !== "online";
      watchReceipts();
    },
    deferSettlement(done) {
      if (!pending.size) return false;
      if (!resume) {
        resume = done;
        // Bound the wait for a missing or rejected receipt on a live link.
        watchReceipts();
      }
      return true;
    },
    close() {
      resume = null;
      drain();
    },
  };
}

// Festival balls are personal boss rewards, independent of pickup distance or
// the replica seeing the killing blow. Carry the full ledger so reconnects and
// the final packet also cover bosses that disappeared between snapshots.
export function partyFestivalState(game) {
  return game.standaloneParty && game.localStageLoot && game.script.season
    ? {balls:[...game.runBalls]} : {};
}

export function syncPartyFestivalBalls(game, balls) {
  if (!game.standaloneParty || !game.localStageLoot || !game.script.season
    || !Array.isArray(balls) || balls.length > 32 || balls.some(ball => !FESTIVAL_BALLS.includes(ball))) return;
  game.partyFestivalSynced = true;
  // Merge counts, keeping rewards already observed locally when a newer host
  // has an older snapshot. Repeated snapshots must never duplicate rewards.
  const remaining = FESTIVAL_BALLS.map(() => 0);
  for (const ball of game.runBalls) remaining[ball]++;
  for (const ball of balls) {
    if (remaining[ball] > 0) remaining[ball]--;
    else game.runBalls.push(ball);
  }
}

function partyJewelsEnabled(game) {
  return game.standaloneParty && game.localStageLoot && !game.pvp && !game.serverDrops
    && !game.isStory && !game.script.arena && game.itemTier() >= 3;
}

// The host can collect a jewel before the first pickup update. Credit the roll
// at spawn and let each player collect their own beam for the notification.
export function recordPartyJewel(game, drop) {
  if (!partyJewelsEnabled(game)) return;
  drop.partyJewel = true;
  (game.partyJewelDrops ??= []).push([drop.jewel, Math.round(drop.x), Math.round(drop.y)]);
  game.runJewels.push(drop.jewel);
}

export function partyBossRewards(game) {
  const rewards = partyFestivalState(game);
  if (game.partyJewelDrops?.length) rewards.jewels = game.partyJewelDrops.map(row => [...row]);
  return rewards;
}

export function syncPartyBossRewards(game, packet) {
  syncPartyFestivalBalls(game, packet.balls);
  const rows = packet.jewels;
  if (!rows || !partyJewelsEnabled(game) || !validPartyJewels(rows)) return;
  // The host appends one row per successful roll. A successor keeps the same
  // prefix. Replaying a snapshot or the final packet cannot pay twice.
  for (let i = game.partyJewelDrops?.length ?? 0; i < rows.length; i++) {
    const [key, x, y] = rows[i];
    game.spawnJewelPickup(x, y, key);
  }
}

// Announcement for a battle-host change the room service made because the
// host's tab went to the background. Returns null for other handoffs, which
// keep their original "the leader left" wording.
export function partyAwayHostText(why, role, name = "?") {
  if (why !== "away") return null;
  if (role === "took") return "隊友切到背景，改由你負責戰鬥運算。";
  if (role === "gave") return `你切到背景，戰鬥運算已交給 ${name}。`;
  return `負責運算的隊友切到背景，改由 ${name} 接手。`;
}
