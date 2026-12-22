// Match the native cooperative support range. Keep all calculations in world
// coordinates; the camera's screen scale must not change who receives healing.
export const PARTY_HEAL_RANGE = 520;
export const PARTY_HEAL_PULSE_ALLY_RATIO = 0.15;
const potionReceipts = new WeakMap();
const positive = value => Number.isFinite(value) && value > 0 && value <= 1e9;

// Scale at the caster, before splitting into self healing, pulses and party
// packets. Recipients always use the amount sent, even if they also have Aliza.
export function skillHealing(game, amount) {
  return amount * (game.stats.skillHealMult ?? 1);
}

// The team that shares support: a guild war, a party on the shared world boss map
// (standalone-world-boss-arena.js), or a normal party battle.
export const supportTeam = game => game.guildWar ?? game.huntTeam ?? game.coop;
const sharesSupport = game => !!(game.standaloneParty || game.guildWar || game.huntTeam);

function nearbyMates(game, range) {
  if (game.player.dead) return [];
  const team=supportTeam(game);
  if (!game.guildWar && (!sharesSupport(game) || !team?.started || !team.link?.online)) return [];
  const radius = Math.max(0, Math.min(PARTY_HEAL_RANGE, range));
  return [...team.mates].filter(([,mate]) => mate.avatar?.player && !mate.down && mate.hp > 0 && mate.mhp > 0
    && Math.hypot(mate.avatar.x-game.player.x, mate.avatar.y-game.player.y) <= radius);
}

export function hasInjuredPartyMate(game, range = PARTY_HEAL_RANGE) {
  return nearbyMates(game,range).some(([,mate]) => mate.hp < mate.mhp);
}

export function sharePartyHealPulse(game, baseHealing) {
  if (!sharesSupport(game) || !positive(baseHealing)) return;
  game.shareParty({src:"heal",heal:baseHealing*PARTY_HEAL_PULSE_ALLY_RATIO});
}

export function sharePartyHealingZone(game, source, x, y, radius, healing) {
  if (!sharesSupport(game) || !positive(healing)) return;
  game.shareParty({src:source,heal:healing,area:[Math.round(x),Math.round(y),Math.round(Math.min(PARTY_HEAL_RANGE,radius))]});
}

// Preserve Potion Pitcher's single-target role. Ties prefer self; full or only
// slightly injured characters do not consume a cast. Solo behavior stays at 80%.
export function partyPotionTarget(game) {
  const candidates=[];
  if (!game.player.dead && game.hp > 0 && game.stats.maxHp > 0) candidates.push({mid:supportTeam(game)?.me,self:true,hp:game.hp,maxHp:game.stats.maxHp});
  for (const [mid,mate] of nearbyMates(game,PARTY_HEAL_RANGE)) candidates.push({mid,self:false,hp:mate.hp,maxHp:mate.mhp});
  return candidates.filter(target=>target.hp<=target.maxHp*0.8)
    .sort((a,b)=>a.hp/a.maxHp-b.hp/b.maxHp)[0]??null;
}

export function applyPartyPotion(game, target, healing, regeneration = 0) {
  if (!target || !positive(healing)) return;
  if (target.self) {
    game.healPlayer(healing);
    if (positive(regeneration)) game.addBuff("regen",regeneration,5,"potion_pitcher");
    return;
  }
  if (!sharesSupport(game)) return;
  // Do not put this targeted amount in legacy `heal`/`buffs`: older clients
  // would interpret those fields as an area heal and heal every party member.
  game.shareParty({src:"potion_pitcher",potion:{id:crypto.randomUUID(),to:target.mid,amount:healing,regen:regeneration}});
}

// Called after native distance/dead checks. Regular Heal, Blessing and ground
// support keep their existing path. A targeted potion is applied once, only to
// its chosen party slot, even if the same receipt is delivered twice.
export function consumePartySupport(game, effect) {
  if (!effect?.potion) return effect;
  const potion=effect.potion;
  if (!sharesSupport(game) || effect.src!=="potion_pitcher" || potion.to!==supportTeam(game)?.me
    || typeof potion.id!=="string" || !/^[a-f\d]{8}-[a-f\d]{4}-[a-f\d]{4}-[a-f\d]{4}-[a-f\d]{12}$/i.test(potion.id) || !positive(potion.amount)
    || !Number.isFinite(potion.regen) || potion.regen<0 || potion.regen>1e9) return null;
  const seen=potionReceipts.get(game)??new Set();
  if (seen.has(potion.id)) return null;
  seen.add(potion.id);if(seen.size>256)seen.delete(seen.values().next().value);potionReceipts.set(game,seen);
  return {src:"potion_pitcher",heal:potion.amount,buffs:potion.regen>0?[["regen",potion.regen,5]]:[]};
}
