import { BLEED_ON_HIT, HIT_DRAIN_FRACTION, METEOR_ON_HIT, NIGHTMARE_CURSE, SONIC_BLOW_ON_HIT, createTriggeredSkill } from "./standalone-card-triggers.js";
import { GIANT_WHISPER, PRISON_SLEEP, PRISON_STUN } from "./standalone-glast-heim.js";
import { DETALE_WARD, NOVUS_BLIND } from "./standalone-abyss-lake.js";
import { PUNK, TIMEHOLDER } from "./standalone-clock-tower-cards.js";
import { COOKIE_FEAST, MARIN_CHILL, PUMPKIN, ICE_TITAN_GUARD, ANTONIO_GIFT, GOBLIN_SNOWBALL, STORM_GUST, GARM_HOWL } from "./standalone-xmas-cards.js";

// Score stat changes, never card IDs. Conditional effects use an estimated
// coverage, not the particular enemies in the currently selected stage.
const LIMITED_TARGET_SHARE = 0.25;
const REGEN_KNEE = 3; // HP/s per card
const DAMAGE_UNIT = 500; // total base damage per cast at neutral power
const RANGE_UNIT = 100; // world units
const CONTROL_SHARE = 0.5; // bosses ignore crowd control
const KILLS_PER_SECOND = 1; // estimate for kill-count effects
const HEAL_SHARE = 0.25; // healed max HP per minute, valued against max HP %

// Read the unmodified skill at its triggered level. Never fire it, roll for
// hits, or use the wearer's build to determine the value of the card itself.
export function scoreTriggeredSkill(chance, skill, weights) {
  const { cfg, level, dmgScale } = skill;
  const impacts = Math.round(cfg.ticks?.(level) ?? cfg.burst?.() ?? 1);
  if (chance <= 0 || impacts <= 0) return 0;
  const damage = cfg.dmg(level) * dmgScale * impacts;
  const spread = cfg.scatter === false ? 0 : cfg.area?.(level) ?? 0;
  // Scatter extends reach but does not cover the entire area.
  const reach = (cfg.tickRadius ?? 0) + spread / 2;
  const damageScore = weights.damageMult * Math.log2(1 + damage / DAMAGE_UNIT);
  const areaScore = weights.areaMult * reach / (RANGE_UNIT + reach);

  const hit = cfg.hit?.(level, skill) ?? {};
  const stun = hit.stun ? Math.min(1, Math.max(0, hit.stunChance ?? 1)) : 0;
  // Value one or more successful stuns across the impacts, not a stack of
  // simultaneous stuns. A stunned target cannot also be knocked back.
  const stunSeconds = (1 - (1 - stun) ** impacts) * (hit.stun ?? 0);
  const knock = hit.knock ?? 0;
  const displacement = (1 - stun) * 0.25 * knock / (RANGE_UNIT + knock);
  const controlScore = weights.stunChance * CONTROL_SHARE * (stunSeconds + displacement);
  return chance * (damageScore + areaScore + controlScore);
}

// Extended combat stats use the same units as the corresponding core stats.
// Only supported numeric effects contribute. State flags and counters do not.
function extendedScore(ext, weights, skills) {
  const {
    orcArcherChance = 0, orcDamage = 0, neutralResist = 0, demonResist = 0,
    aliceGuard = 0, darkIllusion = 0, giantWhisper = 0,
    physicalBossDamage = 0, magicBossDamage = 0, physicalMobDamage = 0,
    punkSpeed = 0, clockGuard = 0, alarmHp = 0, timeholderMatk = 0,
    meleeReflect = 0, hunterFlyChance = 0,
    killerMantisChance = 0, darkLordMeteorChance = 0, mayaCounter = 0,
    basicAttackSpeed = 0, killExpBonus = 0, extraDamageTaken = 0, nightmareCurseChance = 0,
    silenceResist = 0, nightmareSlowResist = 0,
    performerDamage = 0, sonicBlowChance = 0, counterStunChance = 0, counterSleepChance = 0, undeadExp = 0, humanDrain = 0,
    wizardFireDamage = 0, magicResist = 0, magicWardChance = 0, spellBreakChance = 0, counterBlindChance = 0, dragonExp = 0,
    xmasCookieHeal = 0, xmasChillChance = 0, xmasFrozenDamage = 0, xmasRangedPhysicalDamage = 0, xmasPumpkin = 0,
    xmasIceGuard = 0, xmasGiftHeal = 0, xmasSnowball = 0, xmasLowHpGuard = 0, xmasStormGust = 0, xmasHowl = 0,
  } = ext;
  // All monsters grant this bonus. Keep its damage cost outside the limited-target discount.
  const killExpScore = killExpBonus * weights.expMult / (1 + extraDamageTaken);
  const limited = orcArcherChance * weights.expMult
    + aliceGuard * weights.damageReduction / (1 + aliceGuard)
    + giantWhisper * (GIANT_WHISPER.atk * (weights.atk ?? 0) + GIANT_WHISPER.hp * (weights.maxHpPct ?? 0)
      + GIANT_WHISPER.crit * (weights.critChance ?? 0))
    + (silenceResist + nightmareSlowResist) * weights.stunChance * CONTROL_SHARE
    + (undeadExp + dragonExp) * weights.expMult + humanDrain * (weights.lifesteal ?? 0)
    + (performerDamage + wizardFireDamage + orcDamage + physicalMobDamage + xmasFrozenDamage + xmasRangedPhysicalDamage) * weights.damageMult
    + (magicResist + spellBreakChance + magicWardChance * DETALE_WARD.seconds + neutralResist + demonResist + clockGuard + xmasLowHpGuard) * weights.damageReduction
    // The pumpkin repeats one critical hit on the enemies around the target.
    + (xmasPumpkin ? xmasPumpkin * (weights.areaMult ?? 0) * PUMPKIN.radius / (RANGE_UNIT + PUMPKIN.radius) : 0);
  const triggered = darkLordMeteorChance
    ? scoreTriggeredSkill(darkLordMeteorChance, createTriggeredSkill(skills, METEOR_ON_HIT), weights)
    : 0;
  const sonic = sonicBlowChance
    ? scoreTriggeredSkill(sonicBlowChance, createTriggeredSkill(skills, SONIC_BLOW_ON_HIT), weights)
    : 0;
  // HP-based damage is measured in multiples of max HP, avoiding a GS
  // feedback loop when other equipment or buffs change the player's HP.
  const bleed = BLEED_ON_HIT.maxHpPerSecond * BLEED_ON_HIT.seconds;
  // A slow removes half of movement speed. Do not count it as a full stun.
  const curse = nightmareCurseChance * (
    NIGHTMARE_CURSE.mark * NIGHTMARE_CURSE.markTime * weights.damageMult
    + .5 * NIGHTMARE_CURSE.slow * weights.stunChance * CONTROL_SHARE
  );
  // Damage ends a sleep early, so count half of its duration.
  const counter = (counterStunChance * PRISON_STUN.seconds + counterSleepChance * PRISON_SLEEP.seconds * .5
    + counterBlindChance * NOVUS_BLIND.seconds)
    * weights.stunChance * CONTROL_SHARE;
  return limited * LIMITED_TARGET_SHARE + killExpScore + curse + sonic + counter
    + darkIllusion * (weights.castHaste ?? 0)
    + basicAttackSpeed * (weights.basicAttackSpeed ?? 0)
    + (physicalBossDamage + magicBossDamage) * weights.bossEliteMult
    + alarmHp * (weights.maxHpPct ?? 0)
    + punkSpeed * (weights.speedMult ?? 0) * PUNK.duration / PUNK.cooldown
    + timeholderMatk * weights.damageMult
    + (timeholderMatk ? weights.stunChance * CONTROL_SHARE * TIMEHOLDER.duration / TIMEHOLDER.cooldown : 0)
    + meleeReflect * weights.endureReflect
    // Maya negates the whole hit and counters for ten attack units.
    + mayaCounter * (weights.damageReduction + weights.damageMult * Math.log2(1 + 10))
    + hunterFlyChance * HIT_DRAIN_FRACTION * weights.lifesteal
    + killerMantisChance * weights.dotDmg * Math.log2(1 + bleed)
    + xmasScore(ext, weights)
    + triggered;
}

// Snow Festival cards. Healing is max HP restored per minute; slows count as half a stun.
function xmasScore({ xmasCookieHeal = 0, xmasGiftHeal = 0, xmasChillChance = 0, xmasSnowball = 0,
  xmasIceGuard = 0, xmasStormGust = 0, xmasHowl = 0 }, weights) {
  if (!(xmasCookieHeal || xmasGiftHeal || xmasChillChance || xmasSnowball || xmasIceGuard || xmasStormGust || xmasHowl)) return 0;
  const control = (weights.stunChance ?? 0) * CONTROL_SHARE;
  const healed = xmasCookieHeal * 60 * KILLS_PER_SECOND / COOKIE_FEAST.kills + xmasGiftHeal * 60 / ANTONIO_GIFT.every;
  return healed * (weights.maxHpPct ?? 0) * HEAL_SHARE
    + (xmasChillChance * MARIN_CHILL.seconds + xmasSnowball * GOBLIN_SNOWBALL.seconds) * .5 * control
    + xmasIceGuard * ICE_TITAN_GUARD.seconds * control
    + (xmasStormGust ? control * STORM_GUST.freeze / STORM_GUST.cooldown
      + LIMITED_TARGET_SHARE * (weights.areaMult ?? 0) * STORM_GUST.radius / (RANGE_UNIT + STORM_GUST.radius) : 0)
    + (xmasHowl ? control * GARM_HOWL.freeze / GARM_HOWL.cooldown
      + (weights.damageReduction ?? 0) * GARM_HOWL.immune / GARM_HOWL.cooldown : 0);
}

export function scoreStatChanges(before, after, weights, relativeWeights, isCard = false, skills) {
  let score = extendedScore(after.ext, weights, skills) - extendedScore(before.ext, weights, skills);
  for (const key of Object.keys(before)) {
    if (key === "ext") continue;
    let amount = after[key] - before[key];
    if (!amount) continue;
    // A bonus EXP gem duplicates a regular gem. A 10% chance is valued
    // like +10% EXP. The combat stat and the chance to drop a card are untouched.
    if (key === "extraGemChance") {
      score += amount * weights.expMult;
      continue;
    }
    if (isCard && key === "regen" && amount > 0) {
      // Keep the existing curve through 3 HP/s. Above it, at most another
      // quarter of the regen weight (3 GS) can be earned per card.
      const base = Math.min(amount, REGEN_KNEE);
      amount = base / (1 + base / 1.5) + 0.25 * (amount - base) / amount;
    }
    const relative = relativeWeights[key];
    score += relative === undefined
      ? (weights[key] ?? 0) * amount
      : relative * (amount / before[key]);
  }
  return score;
}
