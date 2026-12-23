import { ORIGINAL_ADVANCED_SKILL_NAMES } from "./standalone-advanced-skill-names.js";
import { hasInjuredPartyMate, sharePartyHealingZone, skillHealing } from "./standalone-party-healing.js";
import { glastAdvancement, hasGlastAdvancement } from "./standalone-glast-heim-story.js";

// Advanced attacks start above the second jobs' 1.3 damage floor. Guild war keeps the unscaled base damage.
const ADVANCED_DAMAGE_SCALE = 1.5;
// Raises for attacks that trail the second-job skills. Each value multiplies the 1.5 scale.
const ADVANCED_DAMAGE_TUNING = {
  advanced_spiral: 1.7, advanced_shield_chain: 1.9, advanced_falcon_assault: 1.7,
  advanced_investigate: 1.9, advanced_chain_crush: 1.55,
  advanced_spider_web: 1.8, advanced_fog: 1.4, advanced_mind_breaker: 1.2,
  advanced_ankle_snare: 2, advanced_freezing_trap: 1.6, advanced_sharpshot: 1.9,
  advanced_frost_joke: 2, advanced_scream: 2, advanced_tarot: 1.3,
  advanced_basilica: 1.3, advanced_lex_aeterna: 2,
  advanced_close_confine: 1.8, advanced_full_strip: 1.3, advanced_strip_armor: 1.2,
  advanced_hammer_fall: 1.5,
};
// High Wizard already leads in area damage. The others grow with hybrid ATK, max HP or the skill they copy.
const ADVANCED_DAMAGE_EXCLUSIONS = new Set([
  "advanced_ganbantein", "advanced_gravity", "advanced_napalm_vulcan", "advanced_magic_crasher", "advanced_soul_drain",
  "advanced_soul_rend", "advanced_acid_bomb", "advanced_sphere_mine", "advanced_martyr",
  "advanced_preserve",
]);

export function advancedDamageScale(id) {
  return ADVANCED_DAMAGE_EXCLUSIONS.has(id) ? 1 : ADVANCED_DAMAGE_SCALE * (ADVANCED_DAMAGE_TUNING[id] ?? 1);
}

// The original skill IDs link each adaptation to its RO counterpart.
const skills = {
  lord_knight: {
    id: "advanced_spiral", source: "LK_SPIRALPIERCE", icon: "lk_spiralpierce",
    name: ["Spiral Pierce", ORIGINAL_ADVANCED_SKILL_NAMES.LK_SPIRALPIERCE],
    description: ["Strike one target five times, 0.12 seconds apart. The first hit stuns regular enemies for 0.7 seconds.", "對目標連續刺擊五次，每次間隔 0.12 秒，第一擊會暈眩一般敵人 0.7 秒。"],
    type: "single", tags: ["physical", "melee", "single", "burst", "neutral"],
    range: 210, damage: 18, cooldown: 6, castTime: 0.35, color: 0xfba45f, sound: "hit_sword",
    cast({ enemy, hit, repeat, show, point }) {
      show(point, 36);
      repeat(5, 0.12, index => hit(enemy, 1, index === 0 ? { stun: 0.7 } : {}));
    },
  },
  paladin: {
    id: "advanced_martyr", source: "PA_SACRIFICE", icon: "pa_sacrifice",
    name: ["Martyr's Reckoning", ORIGINAL_ADVANCED_SKILL_NAMES.PA_SACRIFICE],
    description: ["Above 35% HP, spend 5% of max HP to strike a target and nearby enemies. Each HP spent adds 2 base damage with no cap. Nearby enemies take 70% damage.", "生命高於 35% 時，消耗最大 HP 的 5% 轟擊目標及周圍敵人。每消耗 1 HP，追加 2 點基礎傷害，無上限。周圍敵人受到主目標傷害的 70%。"],
    type: "aoe", tags: ["physical", "melee", "area", "holy"],
    range: 175, radius: 106, damage: 78, cooldown: 8, color: 0xffcc67, sound: "ef_endure", noRepeat: true,
    hpCostRatio: 0.05, damagePerHp: 2,
    canCast: game => game.hp > game.stats.maxHp * 0.35,
    cast({ game, enemy, point, area, visualOnly }) {
      let spentHp = 0;
      if (!visualOnly && !game.god) {
        const previousHp = game.hp;
        game.hp = Math.max(1, previousHp - game.stats.maxHp * this.hpCostRatio);
        spentHp = previousHp - game.hp;
      }
      const strength = 1 + spentHp * this.damagePerHp / this.damage;
      area(point, target => target === enemy ? strength : strength * 0.7);
    },
  },
  high_wizard: {
    id: "advanced_gravity", source: "HW_GRAVITATION", icon: "hw_gravitation",
    name: ["Gravitation Field", ORIGINAL_ADVANCED_SKILL_NAMES.HW_GRAVITATION],
    description: ["Create a fixed gravity well with four pulses, 0.55 seconds apart. Each pulse slows enemies by 50% for 0.8 seconds.", "在目標位置留下固定重力場，每 0.55 秒造成一次傷害，共四次。每次命中會使敵人移速降低 50%，持續 0.8 秒。"],
    type: "zone", tags: ["magic", "ground", "area", "persistent", "neutral"],
    ground: true, range: 460, radius: 135, damage: 27, cooldown: 9, castTime: 0.75, color: 0x999afa, sound: "ef_soulstrike",
    cast({ point, field }) {
      field(point, 4, 0.55, 1, { slow: 0.8 });
    },
  },
  professor: {
    id: "advanced_fog", source: "PF_FOGWALL", icon: "pf_fogwall",
    name: ["Wall of Fog", ORIGINAL_ADVANCED_SKILL_NAMES.PF_FOGWALL],
    description: ["Leave fixed mist at your feet with four pulses, 0.65 seconds apart. Each pulse blinds regular enemies for 0.75 seconds and slows enemies by 50% for 0.95 seconds.", "在腳下留下固定迷霧，每 0.65 秒造成一次傷害，共四次。每次命中使一般敵人失明 0.75 秒，並使敵人移速降低 50%，持續 0.95 秒。"],
    type: "zone", tags: ["magic", "ground", "area", "persistent", "water"],
    self: true, range: 180, radius: 145, damage: 15, cooldown: 10, color: 0x80d5c9, sound: "water_spray",
    cast({ point, field }) {
      field(point, 4, 0.65, 1, { blind: 0.75, slow: 0.95 });
    },
  },
  sniper: {
    id: "advanced_sharpshot", source: "SN_SHARPSHOOTING", icon: "sn_sharpshooting",
    name: ["Sharp Shooting", ORIGINAL_ADVANCED_SKILL_NAMES.SN_SHARPSHOOTING],
    description: ["Fire a piercing arrow through every enemy in a straight lane, with 15 percentage points of extra critical chance.", "朝目標射出貫穿箭，傷害直線路徑上的所有敵人，並額外增加 15 個百分點的暴擊率。"],
    type: "aoe", tags: ["physical", "area", "projectile", "neutral"],
    range: 540, length: 590, width: 92, damage: 74, cooldown: 7.5, color: 0xffdc89, sound: "hit_arrow",
    cast({ point, line }) {
      line(point, { critBonus: 0.15 });
    },
  },
  clown: {
    id: "advanced_marionette", source: "CG_MARIONETTE", icon: "cg_marionette",
    name: ["Marionette Control", ORIGINAL_ADVANCED_SKILL_NAMES.CG_MARIONETTE],
    description: ["Stun a regular target for 1.1 seconds and strike its position twice, 0.65 seconds apart, damaging nearby enemies.", "暈眩一般目標 1.1 秒，並在抓住它的位置震擊兩次，傷害周圍敵人，兩次間隔 0.65 秒。"],
    type: "zone", tags: ["magic", "ground", "area", "persistent", "neutral"],
    range: 365, radius: 120, damage: 38, cooldown: 8, color: 0xf59cbf, sound: "mc_loud",
    cast({ game, enemy, point, field, visualOnly }) {
      if (!visualOnly) game.applyStatus(enemy, { stun: 1.1 });
      field(point, 2, 0.65, 1);
    },
  },
  gypsy: {
    id: "advanced_tarot", source: "CG_TAROTCARD", icon: "cg_tarotcard",
    name: ["Tarot Card of Fate", ORIGINAL_ADVANCED_SKILL_NAMES.CG_TAROTCARD],
    description: ["Randomly deal 135% damage, or 90% damage with a 2-second 50% slow, or 90% damage with knockback. Each card is equally likely.", "等機率抽出三種牌之一，對敵群造成 135% 傷害、90% 傷害並緩速 50% 共 2 秒，或 90% 傷害並擊退一般敵人。"],
    type: "aoe", tags: ["magic", "ground", "area", "neutral"],
    range: 395, radius: 126, damage: 59, cooldown: 7.5, color: 0xcc9cf7, sound: "ef_soulstrike",
    cast({ point, area, random, visualOnly }) {
      const roll = visualOnly ? 0 : random();
      if (roll < 1 / 3) area(point, () => 1.35);
      else if (roll < 2 / 3) area(point, () => 0.9, { slow: 2 });
      else area(point, () => 0.9, { knock: 170 });
    },
  },
  high_priest: {
    id: "advanced_assumptio", source: "HP_ASSUMPTIO", icon: "hp_assumptio",
    name: ["Assumptio", ORIGINAL_ADVANCED_SKILL_NAMES.HP_ASSUMPTIO],
    description: ["When enemies approach, protect yourself for 5 seconds with 30 percentage points of damage reduction, combined with other reductions up to the game's cap.", "敵人靠近時，對自己展開持續 5 秒的護幕，增加 30 個百分點的減傷，與既有減傷合併計算並受總上限限制。"],
    type: "buff", tags: ["buff", "holy"],
    self: true, range: 235, cooldown: 16, duration: 5, color: 0xffeab0, sound: "ef_angelus",
    cast({ game, point, show, duration, id, visualOnly }) {
      show(point, 68);
      if (!visualOnly) game.addBuff("advancedWard", 0.3, duration, id);
    },
  },
  champion: {
    id: "advanced_glacier_fist", source: "CH_TIGERFIST", icon: "ch_tigerfist",
    name: ["Tiger Fist", ORIGINAL_ADVANCED_SKILL_NAMES.CH_TIGERFIST],
    description: ["Punch a nearby target and hit surrounding enemies for 65% damage. Regular enemies hit are stunned for 1.4 seconds.", "重拳震擊近身目標，周圍敵人受到 65% 傷害。命中的一般敵人會暈眩 1.4 秒。"],
    type: "aoe", tags: ["physical", "melee", "area", "neutral"],
    range: 165, radius: 108, damage: 73, cooldown: 7, color: 0xf5be7f, sound: "hit_fist1",
    cast({ enemy, point, area }) {
      area(point, target => target === enemy ? 1 : 0.65, { stun: 1.4 });
    },
  },
  assassin_cross: {
    id: "advanced_soul_rend", source: "ASC_BREAKER", icon: "asc_breaker",
    name: ["Soul Breaker", ORIGINAL_ADVANCED_SKILL_NAMES.ASC_BREAKER],
    description: ["A blade of mixed physical and magical power bursts on the target, dealing 40% damage to surrounding enemies.", "以物理與魔法混合威力攻擊目標，並在目標身上爆開，對周圍敵人造成 40% 傷害。"],
    type: "aoe", tags: ["hybrid", "area", "ghost"],
    range: 375, radius: 95, damage: 102, cooldown: 7.5, castTime: 0.3, color: 0xe19cf0, sound: "ef_soulstrike",
    cast({ enemy, point, area }) {
      area(point, target => target === enemy ? 1 : 0.4);
    },
  },
  stalker: {
    id: "advanced_full_strip", source: "ST_FULLSTRIP", icon: "st_fullstrip",
    name: ["Full Strip", ORIGINAL_ADVANCED_SKILL_NAMES.ST_FULLSTRIP],
    description: ["Mark enemies to take 15% more damage for 4 seconds. Bosses take 8% more.", "標記一群敵人，4 秒內受到的傷害增加 15%，首領增加 8%。"],
    type: "aoe", tags: ["physical", "area", "neutral"],
    range: 245, radius: 132, damage: 47, cooldown: 9, color: 0xa6d98e, sound: "hit_sword",
    cast({ point, area }) {
      area(point, () => 1, target => ({ mark: target.def.boss ? 0.08 : 0.15, markTime: 4 }));
    },
  },
  whitesmith: {
    id: "advanced_shatter", source: "WS_MELTDOWN", icon: "ws_meltdown",
    name: ["Meltdown", ORIGINAL_ADVANCED_SKILL_NAMES.WS_MELTDOWN],
    description: ["Sweep enemies around you and weaken their attacks by 20% for 4 seconds.", "橫掃周圍敵人，4 秒內降低它們 20% 的攻擊傷害。"],
    type: "aoe", tags: ["physical", "melee", "area", "neutral"],
    self: true, range: 142, radius: 145, damage: 76, cooldown: 8, color: 0xf8a565, sound: "hammerfall",
    cast({ point, area }) {
      area(point, () => 1, { weaken: 0.2, weakenTime: 4 });
    },
  },
  creator: {
    id: "advanced_acid_bomb", source: "CR_ACIDDEMONSTRATION", icon: "cr_aciddemonstration",
    name: ["Acid Demonstration", ORIGINAL_ADVANCED_SKILL_NAMES.CR_ACIDDEMONSTRATION],
    description: ["Throw an explosive that deals 150% initial damage to elites and bosses. The acid pool then hits three times at 32% damage, 0.6 seconds apart.", "投出炸瓶，最初的爆炸對菁英及首領造成 150% 傷害。之後留下酸池，每 0.6 秒造成一次 32% 傷害，共三次。"],
    type: "zone", tags: ["hybrid", "ground", "area", "persistent", "neutral"],
    ground: true, range: 400, radius: 126, damage: 52, cooldown: 9, castTime: 0.45, color: 0xbbdf71, sound: "ef_poisonattack",
    cast({ point, area, field }) {
      area(point, target => target.elite || target.def.boss ? 1.5 : 1);
      field(point, 3, 0.6, 0.32, {}, 0.6);
    },
  },
};

const additionalSkills = [
  {
    id: "advanced_concentration", source: "LK_CONCENTRATION", icon: "lk_concentration", name: "Concentration",
    description: ["For 7 seconds, gain 20 haste and 5 percentage points of critical chance.", "集中攻擊敵人，7 秒內冷卻加速 +20、暴擊率增加 5 個百分點。"],
    type: "buff", tags: ["buff", "neutral"], self: true, range: 260, duration: 7, cooldown: 16,
    color: 0xf3c47b, sound: "ef_endure",
    cast({ buff }) { buff({ haste: 20, crit: 0.05 }); },
  },
  {
    id: "advanced_tension_relax", source: "LK_TENSIONRELAX", icon: "lk_tensionrelax", name: "Relax",
    description: ["Below 60% HP, recover 15% max HP and regenerate 0.5% max HP per second for 6 seconds.", "生命低於 60% 時觸發，恢復最大 HP 的 15%，再於 6 秒內每秒恢復最大 HP 的 0.5%。"],
    type: "buff", tags: ["buff", "neutral"], self: true, range: 250, duration: 6, cooldown: 20,
    allowWithoutEnemy: true, color: 0xf2d09d, sound: "ef_angelus",
    canCast: game => game.hp < game.stats.maxHp * 0.6,
    cast({ game, buff, visualOnly }) {
      buff({ regen: skillHealing(game, game.stats.maxHp * 0.005) });
      if (!visualOnly) game.healPlayer(skillHealing(game, game.stats.maxHp * 0.15));
    },
  },
  {
    id: "advanced_defender", source: "CR_DEFENDER", icon: "cr_defender", name: "Defender",
    description: ["Raise a defensive barrier that grants 20% damage reduction for 6 seconds.", "架起防禦屏障，6 秒內增加 20 個百分點的減傷。"],
    type: "buff", tags: ["buff", "neutral"], self: true, range: 230, duration: 6, cooldown: 17,
    color: 0xc3d6ef, sound: "ef_endure",
    cast({ buff }) { buff({ reduction: 0.2 }); },
  },
  {
    id: "advanced_reflect_shield", source: "CR_REFLECTSHIELD", icon: "cr_reflectshield", name: "Reflect Shield",
    description: ["For 5 seconds, reflect 30% of an attacker's base attack when hit.", "5 秒內受擊時，反射攻擊者基礎攻擊的 30%。"],
    type: "buff", tags: ["buff", "neutral"], self: true, range: 220, duration: 5, cooldown: 17,
    reflect: 0.3, color: 0xdadbf0, sound: "ef_endure",
    cast({ buff }) { buff({ advancedReject: 0.3 }); },
  },
  {
    id: "advanced_magic_crasher", source: "HW_MAGICCRASHER", icon: "hw_magiccrasher", name: "Stave Crasher",
    description: ["Crash magical and physical power into a target, splashing 50% damage to nearby enemies.", "以物理與魔法混合威力打擊目標，並對周圍敵人造成 50% 傷害。"],
    type: "aoe", tags: ["hybrid", "area", "neutral"], range: 360, radius: 90, damage: 72,
    castTime: 0.25, cooldown: 7.5, color: 0xd4b9f1, sound: "ef_soulstrike",
    cast({ enemy, point, area }) { area(point, target => target === enemy ? 1 : 0.5); },
  },
  {
    id: "advanced_ganbantein", source: "HW_GANBANTEIN", icon: "hw_ganbantein", name: "Ganbantein",
    description: ["Disrupt a group's defenses. For 4 seconds, it takes 12% more damage and deals 10% less damage.", "擾亂敵群的防護，4 秒內使其受到的傷害增加 12%、造成的傷害降低 10%。"],
    type: "aoe", tags: ["magic", "area", "neutral"], range: 390, radius: 130, damage: 33,
    castTime: 0.45, cooldown: 11, color: 0xc0b2f1, sound: "ef_soulstrike",
    cast({ point, area }) { area(point, () => 1, { mark: 0.12, markTime: 4, weaken: 0.1, weakenTime: 4 }); },
  },
  {
    id: "advanced_memorize", source: "PF_MEMORIZE", icon: "pf_memorize", name: "Memorize",
    description: ["For 7 seconds, gain 30% casting haste and 10 cooldown haste.", "加快施法，7 秒內詠唱加速 +30%、冷卻加速 +10。"],
    type: "buff", tags: ["buff", "neutral"], self: true, range: 400, duration: 7, cooldown: 17,
    color: 0xc8daf0, sound: "ef_soulstrike",
    cast({ buff }) { buff({ castHaste: 0.3, haste: 10 }); },
  },
  {
    id: "advanced_mind_breaker", source: "PF_MINDBREAKER", icon: "pf_mindbreaker", name: "Mind Breaker",
    description: ["Attack a group and expose it for 4 seconds. Regular enemies take 14% more damage, bosses 8%.", "攻擊並暴露敵群的破綻，4 秒內一般敵人受到的傷害增加 14%，首領增加 8%。"],
    type: "aoe", tags: ["magic", "area", "neutral"], range: 390, radius: 110, damage: 53,
    cooldown: 9, color: 0xb6b8ef, sound: "ef_soulstrike",
    cast({ point, area }) { area(point, () => 1, enemy => ({ mark: enemy.def.boss ? 0.08 : 0.14, markTime: 4 })); },
  },
  {
    id: "advanced_ankle_snare", source: "HT_ANKLESNARE", icon: "ht_anklesnare", name: "Ankle Snare",
    description: ["Place a trap under the target. It stuns regular enemies for 1 second and slows them by 50% for 1.8 seconds.", "在目標腳下設置陷阱，暈眩一般敵人 1 秒，並使敵人移速降低 50%，持續 1.8 秒。"],
    type: "aoe", tags: ["physical", "ground", "area", "neutral"], ground: true,
    range: 400, radius: 110, damage: 28, cooldown: 8,
    color: 0xd7bf8c, sound: "hit_arrow",
    cast({ point, area }) { area(point, () => 1, { stun: 1, slow: 1.8 }); },
  },
  {
    id: "advanced_freezing_trap", source: "HT_FREEZINGTRAP", icon: "ht_freezingtrap", name: "Freezing Trap",
    description: ["A freezing trap pulses twice. It freezes regular enemies for 1 second and slows enemies for 1.2 seconds.", "冰凍陷阱爆發兩次，凍結一般敵人 1 秒，並使敵人移速降低 50%，持續 1.2 秒。"],
    type: "zone", tags: ["physical", "ground", "area", "persistent", "water"], ground: true,
    range: 400, radius: 115, damage: 31, cooldown: 10,
    color: 0xb3e0f7, sound: "water_spray",
    cast({ point, field }) { field(point, 2, 0.6, 1, { freeze: 1, slow: 1.2 }); },
  },
  {
    id: "advanced_special_singer", source: "CG_SPECIALSINGER", icon: "cg_specialsinger", name: "Special Singer",
    description: ["A skilled performance grants 15% damage and 10 haste for 8 seconds.", "以熟練演出強化自己，8 秒內傷害 +15%、冷卻加速 +10。"],
    type: "buff", tags: ["buff", "neutral"], self: true, range: 350, duration: 8, cooldown: 17,
    color: 0xefcea3, sound: "mc_loud",
    cast({ buff }) { buff({ damage: 0.15, haste: 10 }); },
  },
  {
    id: "advanced_frost_joke", source: "BA_FROSTJOKE", icon: "ba_frostjoker", name: "Frost Joke",
    description: ["A chilling joke strikes nearby enemies and freezes regular enemies for 1 second.", "以冷笑話攻擊附近敵人，並凍結一般敵人 1 秒。"],
    type: "aoe", tags: ["magic", "area", "water"], self: true,
    range: 210, radius: 220, damage: 42, cooldown: 10,
    color: 0xb5dce8, sound: "mc_loud",
    cast({ point, area }) { area(point, () => 1, { freeze: 1 }); },
  },
  {
    id: "advanced_scream", source: "DC_SCREAM", icon: "dc_scream", name: "Scream",
    description: ["A piercing scream strikes nearby enemies and stuns regular enemies for 1 second.", "以尖叫聲攻擊附近敵人，並暈眩一般敵人 1 秒。"],
    type: "aoe", tags: ["magic", "area", "neutral"], self: true,
    range: 210, radius: 220, damage: 42, cooldown: 10,
    color: 0xe3b5e8, sound: "mc_loud",
    cast({ point, area }) { area(point, () => 1, { stun: 1 }); },
  },
  {
    id: "advanced_lex_aeterna", source: "PR_LEXAETERNA", icon: "pr_lexaeterna", name: "Lex Aeterna",
    description: ["Mark a group for 4 seconds. Regular enemies take 18% more damage, bosses 10%.", "標記敵群，4 秒內一般敵人受到的傷害增加 18%，首領增加 10%。"],
    type: "aoe", tags: ["magic", "area", "holy"], range: 390, radius: 120, damage: 24,
    cooldown: 10, color: 0xffe5a9, sound: "magnus",
    cast({ point, area }) { area(point, () => 1, enemy => ({ mark: enemy.def.boss ? 0.1 : 0.18, markTime: 4 })); },
  },
  {
    id: "advanced_gloria", source: "PR_GLORIA", icon: "pr_gloria", name: "Gloria",
    description: ["For 7 seconds, gain 10 percentage points of critical chance and 10% critical damage.", "7 秒內暴擊率增加 10 個百分點、暴擊傷害加成 +10%。"],
    type: "buff", tags: ["buff", "holy"], self: true, range: 350, duration: 7, cooldown: 16,
    color: 0xffe3a7, sound: "ef_angelus",
    cast({ buff }) { buff({ crit: 0.1, trueSight: 0.1 }); },
  },
  {
    id: "advanced_investigate", source: "MO_INVESTIGATE", icon: "mo_investigate", name: "Occult Impaction",
    description: ["Drive a powerful strike into one enemy. Bosses take 25% more damage.", "對單一敵人打出強力一擊，對首領的傷害提高 25%。"],
    type: "single", tags: ["physical", "melee", "single", "neutral"],
    range: 185, damage: 88, cooldown: 8, color: 0xf2c08a, sound: "hit_fist1",
    cast({ enemy, point, hit, show }) { show(point, 50); hit(enemy, enemy.def.boss ? 1.25 : 1); },
  },
  {
    id: "advanced_steel_body", source: "MO_STEELBODY", icon: "mo_steelbody", name: "Mental Strength",
    description: ["For 5 seconds, gain 25 percentage points of damage reduction and 6 armor.", "強化身軀，5 秒內減傷增加 25 個百分點、護甲 +6。"],
    type: "buff", tags: ["buff", "neutral"], self: true, range: 230, duration: 5, cooldown: 20,
    color: 0xd0c1aa, sound: "ef_endure",
    cast({ buff }) { buff({ reduction: 0.25, armor: 6 }); },
  },
  {
    id: "advanced_create_poison", source: "ASC_CDP", icon: "asc_cdp", name: "Create Deadly Poison",
    description: ["Mix a poison patch under the target. Three pulses damage and poison enemies.", "在目標腳下調製劇毒區域，以三次脈衝傷害敵人並使其中毒。"],
    type: "zone", tags: ["physical", "ground", "area", "persistent", "poison"], ground: true,
    range: 370, radius: 120, damage: 21, cooldown: 10,
    color: 0xb2d581, sound: "ef_poisonattack",
    cast({ point, field }) { field(point, 3, 0.65, 1, { poison: 4, poisonTime: 1 }); },
  },
  {
    id: "advanced_poison_react", source: "AS_POISONREACT", icon: "as_poisonreact", name: "Poison React",
    description: ["For 6 seconds, retaliate when hit with poison damage equal to 25% of the attacker's base attack.", "6 秒內受擊時，以毒屬性反射攻擊者基礎攻擊的 25%。"],
    type: "buff", tags: ["buff", "poison"], self: true, range: 230, duration: 6, cooldown: 17,
    reflect: 0.25, color: 0xb4d98b, sound: "ef_poisonattack",
    cast({ buff }) { buff({ advancedReject: 0.25 }); },
  },
  {
    id: "advanced_close_confine", source: "RG_CLOSECONFINE", icon: "rg_closeconfine", name: "Close Confine",
    description: ["Bind surrounding regular enemies for 1.2 seconds and slow enemies by 50% for 1.8 seconds.", "束縛周圍一般敵人 1.2 秒，並使敵人移速降低 50%，持續 1.8 秒。"],
    type: "aoe", tags: ["physical", "melee", "area", "neutral"], self: true,
    range: 160, radius: 145, damage: 31, cooldown: 9,
    color: 0xbfd0af, sound: "hit_sword",
    cast({ point, area }) { area(point, () => 1, { stun: 1.2, slow: 1.8 }); },
  },
  {
    id: "advanced_strip_armor", source: "RG_STRIPARMOR", icon: "rg_striparmor", name: "Divest Armor",
    description: ["Expose a group for 4 seconds. Regular enemies take 10% more damage, bosses 6%.", "暴露敵群的鎧甲破綻，4 秒內一般敵人受到的傷害增加 10%，首領增加 6%。"],
    type: "aoe", tags: ["physical", "area", "neutral"], range: 300, radius: 115, damage: 49,
    cooldown: 9, color: 0xc4c8a5, sound: "hit_sword",
    cast({ point, area }) { area(point, () => 1, enemy => ({ mark: enemy.def.boss ? 0.06 : 0.1, markTime: 4 })); },
  },
  {
    id: "advanced_weapon_refine", source: "WS_WEAPONREFINE", icon: "ws_weaponrefine", name: "Upgrade Weapon",
    description: ["Polish your weapon in combat. For 8 seconds, gain 8 percentage points of critical chance and 20% critical damage.", "在戰鬥中研磨武器，8 秒內暴擊率增加 8 個百分點、暴擊傷害加成 +20%。"],
    type: "buff", tags: ["buff", "neutral"], self: true, range: 280, duration: 8, cooldown: 18,
    color: 0xe6bc87, sound: "hammerfall",
    cast({ buff }) { buff({ crit: 0.08, trueSight: 0.2 }); },
  },
  {
    id: "advanced_hammer_fall", source: "BS_HAMMERFALL", icon: "bs_hammerfall", name: "Hammer Fall",
    description: ["Slam the ground around you, damaging enemies and stunning regular enemies for 1.3 seconds.", "重擊周圍地面造成傷害，並暈眩一般敵人 1.3 秒。"],
    type: "aoe", tags: ["physical", "melee", "area", "neutral"], self: true,
    range: 160, radius: 155, damage: 48, cooldown: 9,
    color: 0xe4b37f, sound: "hammerfall",
    cast({ point, area }) { area(point, () => 1, { stun: 1.3 }); },
  },
  {
    id: "advanced_sphere_mine", source: "AM_SPHEREMINE", icon: "am_spheremine", name: "Summon Marine Sphere",
    description: ["Prepare a living explosive under the target. It bursts after 0.7 seconds and knocks back regular enemies.", "在目標腳下培養生物炸彈，0.7 秒後爆炸，傷害並擊退一般敵人。"],
    type: "zone", tags: ["hybrid", "ground", "area", "persistent", "neutral"], ground: true,
    range: 380, radius: 135, damage: 81, cooldown: 10,
    color: 0xbad58a, sound: "ef_poisonattack",
    cast({ point, field }) { field(point, 1, 0, 1, { knock: 100 }, 0.7); },
  },
  {
    id: "advanced_berserk_pitcher", source: "AM_BERSERKPITCHER", icon: "am_berserkpitcher", name: "Berserk Pitcher",
    description: ["A combat potion grants 20 haste and 10% damage for 7 seconds.", "投擲戰鬥藥水強化自己，7 秒內冷卻加速 +20、傷害 +10%。"],
    type: "buff", tags: ["buff", "neutral"], self: true, range: 300, duration: 7, cooldown: 17,
    color: 0xcbd593, sound: "ef_angelus",
    cast({ buff }) { buff({ haste: 20, damage: 0.1 }); },
  },
  {
    id: "advanced_aura_blade", source: "LK_AURABLADE", icon: "lk_aurablade", name: "Aura Blade",
    description: ["Empower your attacks for 8 seconds: damage +20%.", "8 秒內傷害 +20%。"],
    type: "buff", tags: ["buff", "neutral"], self: true, range: 260, duration: 8, cooldown: 16,
    color: 0xffca78, sound: "ef_endure",
    cast({ buff }) { buff({ damage: 0.2 }); },
  },
  {
    id: "advanced_parrying", source: "LK_PARRYING", icon: "lk_parrying", name: "Parrying",
    description: ["For 5 seconds, block 25% of incoming attacks.", "5 秒內有 25% 機率格擋攻擊。"],
    type: "buff", tags: ["buff", "neutral"], self: true, range: 200, duration: 5, cooldown: 15,
    color: 0xc4dbf6, sound: "ef_endure",
    cast({ buff }) { buff({ autoguard: 0.25 }); },
  },
  {
    id: "advanced_berserk", source: "LK_BERSERK", icon: "lk_berserk", name: "Berserk",
    description: ["Below 60% HP, gain 35% damage and 20 haste for 6 seconds.", "生命低於 60% 時觸發，6 秒內傷害 +35%、冷卻加速 +20。"],
    type: "buff", tags: ["buff", "neutral"], self: true, range: 260, duration: 6, cooldown: 22,
    color: 0xf47c70, sound: "ef_endure", canCast: game => game.hp < game.stats.maxHp * 0.6,
    cast({ buff }) { buff({ damage: 0.35, haste: 20 }); },
  },
  {
    id: "advanced_shield_chain", source: "PA_SHIELDCHAIN", icon: "pa_shieldchain", name: "Shield Chain",
    description: ["Hit one enemy five times with a chained shield strike.", "以盾牌連擊同一名敵人五次。"],
    type: "single", tags: ["physical", "melee", "single", "neutral"],
    range: 300, damage: 16, cooldown: 6.5, color: 0xecc779, sound: "hit_sword",
    cast({ enemy, point, hit, repeat, show }) {
      show(point, 45);
      repeat(5, 0.1, () => hit(enemy, 1));
    },
  },
  {
    id: "advanced_pressure", source: "PA_PRESSURE", icon: "pa_pressure", name: "Pressure",
    description: ["A holy pillar strikes a group. Bosses take 25% more damage.", "以聖光柱攻擊敵群，對首領的傷害提高 25%。"],
    type: "aoe", tags: ["magic", "area", "holy"], range: 400, radius: 90, damage: 83,
    cooldown: 9, castTime: 0.5, color: 0xffe5a8, sound: "magnus",
    cast({ point, area }) { area(point, enemy => enemy.def.boss ? 1.25 : 1); },
  },
  {
    id: "advanced_gospel", source: "PA_GOSPEL", icon: "pa_gospel", name: "Gospel",
    description: ["Recover 10% HP and gain 12% damage reduction for 6 seconds.", "恢復最大 HP 的 10%，並獲得持續 6 秒的 12% 減傷。"],
    type: "buff", tags: ["buff", "holy"], self: true, range: 240, duration: 6, cooldown: 18,
    color: 0xfce6a0, sound: "ef_angelus",
    cast({ game, buff, visualOnly }) {
      buff({ reduction: 0.12 });
      if (!visualOnly) game.healPlayer(skillHealing(game, game.stats.maxHp * 0.1));
    },
  },
  {
    id: "advanced_napalm_vulcan", source: "HW_NAPALMVULCAN", icon: "hw_napalmvulcan", name: "Napalm Vulcan",
    description: ["Five psychic blasts strike enemies around the target.", "對目標周圍連續造成五次念力爆炸。"],
    type: "aoe", tags: ["magic", "area", "ghost"], range: 420, radius: 90, damage: 20,
    cooldown: 7.5, color: 0xd6adfa, sound: "ef_soulstrike",
    cast({ point, area, repeat }) { repeat(5, 0.14, () => area(point, () => 1)); },
  },
  {
    id: "advanced_magic_power", source: "HW_MAGICPOWER", icon: "hw_magicpower", name: "Mystical Amplification",
    description: ["Increase damage by 25% for 7 seconds.", "7 秒內傷害 +25%。"],
    type: "buff", tags: ["buff", "neutral"], self: true, range: 460, duration: 7, cooldown: 16,
    color: 0xbfa3f4, sound: "ef_soulstrike",
    cast({ buff }) { buff({ damage: 0.25 }); },
  },
  {
    id: "advanced_soul_drain", source: "HW_SOULDRAIN", icon: "hw_souldrain", name: "Soul Drain",
    description: ["Damage a group and recover 3% HP for each enemy defeated by the blast.", "攻擊敵群，每以此招擊倒一名敵人就恢復最大 HP 的 3%。"],
    type: "aoe", tags: ["magic", "area", "ghost"], range: 400, radius: 115, damage: 54,
    cooldown: 10, color: 0xaa8edc, sound: "ef_soulstrike",
    cast({ point, area }) {
      area(point, () => 1, { afterHit(game, enemy) {
        if (enemy.hp <= 0) game.healPlayer(skillHealing(game, game.stats.maxHp * 0.03));
      } });
    },
  },
  {
    id: "advanced_double_casting", source: "PF_DOUBLECASTING", icon: "pf_doublecasting", name: "Double Casting",
    description: ["For 10 seconds, your next two offensive casts each repeat once.", "10 秒內，接下來兩次攻擊技能施放會各追加一次施放。"],
    type: "buff", tags: ["buff", "neutral"], self: true, range: 430, duration: 10, cooldown: 17,
    color: 0x9fd4e8, sound: "ef_soulstrike",
    cast({ charge }) { charge("windWalk", 2); },
  },
  {
    id: "advanced_spider_web", source: "PF_SPIDERWEB", icon: "pf_spiderweb", name: "Spider Web",
    description: ["Bind a group for 1 second and slow it for 2 seconds.", "束縛範圍內的一般敵人 1 秒，並緩速 2 秒。"],
    type: "aoe", tags: ["magic", "area", "neutral"], range: 360, radius: 120, damage: 30,
    cooldown: 9, color: 0xd9dac2, sound: "ef_soulstrike",
    cast({ point, area }) { area(point, () => 1, { stun: 1, slow: 2 }); },
  },
  {
    id: "advanced_soul_burn", source: "PF_SOULBURN", icon: "pf_soulburn", name: "Soul Burn",
    description: ["Strike a group and reduce its attack damage by 15% for 4 seconds.", "攻擊敵群，並在 4 秒內降低其攻擊傷害 15%。"],
    type: "aoe", tags: ["magic", "area", "neutral"], range: 400, radius: 105, damage: 72,
    cooldown: 9, color: 0xb5a4ef, sound: "ef_soulstrike",
    cast({ point, area }) { area(point, () => 1, { weaken: 0.15, weakenTime: 4 }); },
  },
  {
    id: "advanced_falcon_assault", source: "SN_FALCONASSAULT", icon: "sn_falconassault", name: "Falcon Assault",
    description: ["A falcon strikes the target five times.", "獵鷹連續攻擊目標五次。"],
    type: "single", tags: ["physical", "single", "neutral"], range: 520, damage: 20,
    cooldown: 7, color: 0xe4cb8f, sound: "hit_arrow",
    cast({ enemy, point, hit, repeat, show }) {
      show(point, 45);
      repeat(5, 0.12, () => hit(enemy, 1));
    },
  },
  {
    id: "advanced_true_sight", source: "SN_SIGHT", icon: "sn_sight", name: "True Sight",
    description: ["For 7 seconds, gain 10 percentage points of critical chance and 15% critical damage.", "7 秒內暴擊率增加 10 個百分點、暴擊傷害加成 +15%。"],
    type: "buff", tags: ["buff", "neutral"], self: true, range: 520, duration: 7, cooldown: 15,
    color: 0xf3dfa6, sound: "ef_endure",
    cast({ buff }) { buff({ crit: 0.1, trueSight: 0.15 }); },
  },
  {
    id: "advanced_wind_walk", source: "SN_WINDWALK", icon: "sn_windwalk", name: "Wind Walk",
    description: ["For 8 seconds, gain 15% movement speed and 10% dodge chance.", "8 秒內移動速度 +15%、迴避率 +10%。"],
    type: "buff", tags: ["buff", "neutral"], self: true, range: 520, duration: 8, cooldown: 17,
    color: 0xa9e8cb, sound: "ef_endure",
    cast({ buff }) { buff({ speed: 0.15, flee: 0.1 }); },
  },
  {
    id: "advanced_moonlit", source: "CG_MOONLIT", icon: "cg_moonlit", name: "Sheltering Bliss",
    description: ["Create a performance field. Three waves damage and repel regular enemies.", "在腳下建立演奏領域，以三波音浪傷害並擊退一般敵人。"],
    type: "zone", tags: ["magic", "ground", "area", "persistent", "neutral"],
    self: true, range: 190, radius: 145, damage: 24, cooldown: 10,
    color: 0xefc88a, sound: "mc_loud",
    cast({ point, field }) { field(point, 3, 0.7, 1, { knock: 110 }); },
  },
  {
    id: "advanced_hermode", source: "CG_HERMODE", icon: "cg_hermode", name: "Hermode's Rod",
    description: ["Raise a ward that grants 20% damage reduction for 5 seconds.", "展開持續 5 秒、提供 20% 減傷的護幕。"],
    type: "buff", tags: ["buff", "neutral"], self: true, range: 260, duration: 5, cooldown: 17,
    color: 0x99d2ed, sound: "ef_angelus",
    cast({ buff }) { buff({ advancedWard: 0.2 }); },
  },
  {
    id: "advanced_basilica", source: "HP_BASILICA", icon: "hp_basilica", name: "Basilica",
    description: ["Consecrate nearby ground. Three pulses damage enemies and slow them.", "在腳下建立聖域，以三次脈衝傷害並緩速敵人。"],
    type: "zone", tags: ["magic", "ground", "area", "persistent", "holy"],
    self: true, range: 200, radius: 150, damage: 24, cooldown: 12,
    color: 0xffefbd, sound: "magnus",
    cast({ point, field }) { field(point, 3, 0.7, 1, { slow: 1 }); },
  },
  {
    id: "advanced_meditatio", source: "HP_MEDITATIO", icon: "hp_meditatio", name: "Meditatio",
    description: ["Recover 10% HP and regenerate 0.5% max HP per second for 6 seconds.", "恢復最大 HP 的 10%，並在 6 秒內每秒恢復最大 HP 的 0.5%。"],
    type: "buff", tags: ["buff", "holy"], self: true, range: 300, duration: 6, cooldown: 15,
    color: 0xffe9a9, sound: "ef_angelus",
    cast({ game, buff, visualOnly }) {
      buff({ regen: skillHealing(game, game.stats.maxHp * 0.005) });
      if (!visualOnly) game.healPlayer(skillHealing(game, game.stats.maxHp * 0.1));
    },
  },
  {
    id: "advanced_mana_recharge", source: "HP_MANARECHARGE", icon: "hp_manarecharge", name: "Mana Recharge",
    description: ["Gain 20 haste for 7 seconds.", "7 秒內冷卻加速 +20。"],
    type: "buff", tags: ["buff", "holy"], self: true, range: 350, duration: 7, cooldown: 16,
    color: 0xb8dcf2, sound: "ef_angelus",
    cast({ buff }) { buff({ haste: 20 }); },
  },
  {
    id: "advanced_chain_crush", source: "CH_CHAINCRUSH", icon: "ch_chaincrush", name: "Chain Crush Combo",
    description: ["Deliver five strikes followed by a stronger finishing hit.", "連續攻擊五次後，再追加一次較強的終結打擊。"],
    type: "single", tags: ["physical", "melee", "single", "neutral"], range: 185, damage: 17,
    cooldown: 8, color: 0xf6b783, sound: "hit_fist1",
    cast({ enemy, point, hit, repeat, show }) {
      show(point, 45);
      repeat(6, 0.1, index => hit(enemy, index === 5 ? 1.8 : 1));
    },
  },
  {
    id: "advanced_palm_strike", source: "CH_PALMSTRIKE", icon: "ch_palmstrike", name: "Raging Palm Strike",
    description: ["A heavy palm strike damages and knocks back nearby enemies.", "以重掌震擊目標周圍的敵人，並將其擊退。"],
    type: "aoe", tags: ["physical", "melee", "area", "neutral"],
    range: 170, radius: 125, damage: 80, cooldown: 8,
    color: 0xf4c28b, sound: "hit_fist1",
    cast({ point, area }) { area(point, () => 1, { knock: 160 }); },
  },
  {
    id: "advanced_zen", source: "CH_SOULCOLLECT", icon: "ch_soulcollect", name: "Zen",
    description: ["For 10 seconds, empower your next three compatible attacks with an extra target.", "蓄積力量，使 10 秒內的接下來三次可增加目標的攻擊各增加一個目標。"],
    type: "buff", tags: ["buff", "neutral"], self: true, range: 300, duration: 10, cooldown: 15,
    color: 0xf8d69e, sound: "ef_endure",
    cast({ charge }) { charge("targets", 3); },
  },
  {
    id: "advanced_meteor_assault", source: "ASC_METEORASSAULT", icon: "asc_meteorassault", name: "Meteor Assault",
    description: ["Blast surrounding enemies and stun regular enemies for 0.8 seconds.", "震擊周圍敵人，並暈眩一般敵人 0.8 秒。"],
    type: "aoe", tags: ["physical", "melee", "area", "neutral"],
    self: true, range: 150, radius: 155, damage: 73, cooldown: 8,
    color: 0xc8a4ec, sound: "hit_sword",
    cast({ point, area }) { area(point, () => 1, { stun: 0.8 }); },
  },
  {
    id: "advanced_deadly_poison", source: "ASC_EDP", icon: "asc_edp", name: "Enchant Deadly Poison",
    description: ["Increase damage by 30% for 6 seconds.", "6 秒內傷害 +30%。"],
    type: "buff", tags: ["buff", "poison"], self: true, range: 300, duration: 6, cooldown: 18,
    color: 0xb0dc82, sound: "ef_poisonattack",
    cast({ buff }) { buff({ damage: 0.3 }); },
  },
  {
    id: "advanced_katar_mastery", source: "ASC_KATAR", icon: "asc_katar", name: "Advanced Katar Mastery",
    description: ["For 8 seconds, gain 12% damage and 8 percentage points of critical chance.", "8 秒內傷害 +12%、暴擊率增加 8 個百分點。"],
    type: "buff", tags: ["buff", "neutral"], self: true, range: 260, duration: 8, cooldown: 16,
    color: 0xc7e8d3, sound: "ef_endure",
    cast({ buff }) { buff({ damage: 0.12, crit: 0.08 }); },
  },
  {
    id: "advanced_reject_sword", source: "ST_REJECTSWORD", icon: "st_rejectsword", name: "Reject Sword",
    description: ["For 5 seconds, gain 12% damage reduction and reflect 35% of an attacker's base damage when hit.", "5 秒內獲得 12% 減傷，受擊時反射攻擊者基礎攻擊的 35%。"],
    type: "buff", tags: ["buff", "neutral"], self: true, range: 210, duration: 5, cooldown: 16,
    reflect: 0.35, color: 0xc3d3bd, sound: "hit_sword",
    cast({ buff }) { buff({ advancedReject: 0.35, reduction: 0.12 }); },
  },
  {
    id: "advanced_chase_walk", source: "ST_CHASEWALK", icon: "st_chasewalk", name: "Chase Walk",
    description: ["Hide for 3 seconds and gain 20% movement speed.", "隱身 3 秒，期間移動速度 +20%。"],
    type: "buff", tags: ["buff", "neutral"], self: true, range: 260, duration: 3, cooldown: 15,
    color: 0xa9bdc5, sound: "cloaking",
    cast({ game, duration, buff, visualOnly }) {
      if (!visualOnly) game.hidePlayer(duration);
      buff({ speed: 0.2, advancedChase: 1 });
    },
  },
  {
    id: "advanced_preserve", source: "ST_PRESERVE", icon: "st_preserve", name: "Preserve",
    description: ["Repeat one learned attack skill at 65% power. A direct strike is used until another attack is learned.", "以 65% 威力追加施放一個已學攻擊技能。尚無其他攻擊技能時會直接打擊目標。"],
    type: "single", tags: ["physical", "single", "neutral"],
    range: 380, damage: 55, cooldown: 10, color: 0xabcdb8, sound: "ef_soulstrike",
    cast({ enemy, point, show, hit, imitate }) {
      show(point, 50);
      if (!imitate()) hit(enemy, 1);
    },
  },
  {
    id: "advanced_cart_termination", source: "WS_CARTTERMINATION", icon: "ws_carttermination", name: "Cart Termination",
    description: ["A cart smashes the target. The central target takes 50% more damage.", "以手推車撞擊敵群，中心目標受到額外 50% 傷害。"],
    type: "aoe", tags: ["physical", "melee", "area", "neutral"],
    range: 180, radius: 100, damage: 68, cooldown: 7.5, color: 0xdba56d, sound: "hammerfall",
    cast({ enemy, point, area }) { area(point, target => target === enemy ? 1.5 : 1, { knock: 80 }); },
  },
  {
    id: "advanced_cart_boost", source: "WS_CARTBOOST", icon: "ws_cartboost", name: "Cart Boost",
    description: ["For 7 seconds, gain 20% movement speed and 10 haste.", "7 秒內移動速度 +20%、冷卻加速 +10。"],
    type: "buff", tags: ["buff", "neutral"], self: true, range: 280, duration: 7, cooldown: 16,
    color: 0xe3c08e, sound: "ef_endure",
    cast({ buff }) { buff({ speed: 0.2, haste: 10 }); },
  },
  {
    id: "advanced_overthrust_max", source: "WS_OVERTHRUSTMAX", icon: "ws_overthrustmax", name: "Maximum Overthrust",
    description: ["Increase damage by 30% for 7 seconds.", "7 秒內傷害 +30%。"],
    type: "buff", tags: ["buff", "neutral"], self: true, range: 280, duration: 7, cooldown: 18,
    color: 0xf3b773, sound: "ef_endure",
    cast({ buff }) { buff({ damage: 0.3 }); },
  },
  {
    id: "advanced_slim_pitcher", source: "CR_SLIMPITCHER", icon: "cr_slimpitcher", name: "Aid Condensed Potion",
    description: ["Heal yourself and nearby allies. Healing starts at 12% max HP and scales up to twice that amount.", "治療自己及附近隊友，基礎治療量為最大 HP 的 12%，受治療威力強化至多提高一倍。"],
    type: "aoe", tags: ["magic", "area", "holy"], self: true, range: 260, radius: 220,
    healing: true, cooldown: 12, color: 0xa8e8b7, sound: "ef_angelus", allowWithoutEnemy: true,
    cast({ heal }) { heal(0.12); },
  },
  {
    id: "advanced_full_protection", source: "CR_FULLPROTECTION", icon: "cr_fullprotection", name: "Full Chemical Protection",
    description: ["For 6 seconds, gain 18% damage reduction and 3 armor.", "6 秒內減傷 +18%、護甲 +3。"],
    type: "buff", tags: ["buff", "neutral"], self: true, range: 260, duration: 6, cooldown: 17,
    color: 0xacc9e2, sound: "ef_endure",
    cast({ buff }) { buff({ reduction: 0.18, armor: 3 }); },
  },
  {
    id: "advanced_cultivation", source: "CR_CULTIVATION", icon: "cr_cultivation", name: "Cultivate Plant",
    description: ["Grow a patch of spores. Four pulses damage and poison enemies.", "種下孢子植物，以四次脈衝傷害敵人並使其中毒。"],
    type: "zone", tags: ["magic", "ground", "area", "persistent", "poison"],
    ground: true, range: 380, radius: 135, damage: 18, cooldown: 10,
    color: 0x92c96c, sound: "ef_poisonattack",
    cast({ point, field }) { field(point, 4, 0.6, 1, { poison: 3, poisonTime: 1 }); },
  },
];

// Brazilian names and effects use the same skill IDs as the original client.
const skillsPtBR = {
  DC_SCREAM: ["Escândalo", "Um grito agudo atinge os inimigos próximos e atordoa os comuns por 1 segundo."],
  LK_CONCENTRATION: ["Concentração", "Por 7 segundos, ganhe 20 de aceleração e 5 pontos percentuais de chance de crítico."],
  LK_TENSIONRELAX: ["Relaxar", "Abaixo de 60% de HP, recupere 15% do HP máximo e regenere 0,5% do HP máximo por segundo durante 6 segundos."],
  LK_SPIRALPIERCE: ["Perfurar em Espiral", "Acerte o alvo 5 vezes em intervalos de 0,12 s. O primeiro golpe atordoa inimigos comuns por 0,7 s."],
  LK_AURABLADE: ["Lâmina de Aura", "Aumenta o dano dos ataques em 20% por 8 segundos."],
  LK_PARRYING: ["Aparar", "Bloqueia 25% dos ataques recebidos durante 5 segundos."],
  LK_BERSERK: ["Frenesi", "Abaixo de 60% de HP, ganhe 35% de dano e 20 de aceleração por 6 segundos."],
  PA_SACRIFICE: ["Sacrifício do Mártir", "Acima de 35% de HP, gaste 5% do HP máximo para atingir o alvo e inimigos próximos. Cada HP gasto acrescenta 2 de dano base, sem limite. Inimigos próximos recebem 70% do dano."],
  CR_DEFENDER: ["Aura Sagrada", "Cria uma barreira que reduz o dano recebido em 20% por 6 segundos."],
  PA_PRESSURE: ["Gloria Domini", "Um pilar sagrado atinge vários inimigos. Chefes recebem 25% a mais de dano."],
  PA_GOSPEL: ["Canto de Batalha", "Recupera 10% de HP e reduz o dano recebido em 12% por 6 segundos."],
  PA_SHIELDCHAIN: ["Choque Rápido", "Acerte um inimigo 5 vezes com uma sequência de golpes de escudo."],
  CR_REFLECTSHIELD: ["Escudo Refletor", "Por 5 segundos, ao sofrer um golpe, devolva 30% do ataque base do agressor."],
  HW_MAGICPOWER: ["Amplificação Mística", "Aumenta o dano em 25% por 7 segundos."],
  HW_GANBANTEIN: ["Ganbantein", "Enfraquece um grupo de inimigos por 4 segundos. Eles recebem 12% a mais de dano e causam 10% a menos."],
  HW_GRAVITATION: ["Campo Gravitacional", "Cria um campo fixo com 4 pulsos a cada 0,55 s. Cada pulso reduz a velocidade dos inimigos em 50% por 0,8 s."],
  HW_NAPALMVULCAN: ["Vulcão Napalm", "Cinco explosões psíquicas atingem os inimigos ao redor do alvo."],
  HW_MAGICCRASHER: ["Esmagamento Mágico", "Combina força física e mágica contra um alvo. Inimigos próximos recebem 50% do dano."],
  HW_SOULDRAIN: ["Dreno de Alma", "Atinge um grupo e recupera 3% de HP por inimigo derrotado pela explosão."],
  PF_FOGWALL: ["Bruma Ofuscante", "Cria uma névoa fixa aos seus pés com 4 pulsos a cada 0,65 s. Cada pulso cega inimigos comuns por 0,75 s e reduz a velocidade dos inimigos em 50% por 0,95 s."],
  PF_SPIDERWEB: ["Prisão de Teia", "Imobiliza um grupo por 1 segundo e reduz sua velocidade por 2 segundos."],
  PF_SOULBURN: ["Queima de Alma", "Atinge um grupo e reduz o dano de ataque dos alvos em 15% por 4 segundos."],
  PF_MINDBREAKER: ["Enlouquecedor", "Atinge e expõe os alvos por 4 segundos. Inimigos comuns recebem 14% a mais de dano e chefes, 8%."],
  PF_DOUBLECASTING: ["Lanças Duplas", "Nos próximos 10 segundos, as próximas 2 magias ofensivas são repetidas uma vez cada."],
  PF_MEMORIZE: ["Presciência", "Por 7 segundos, ganhe 30% de aceleração de conjuração e 10 de aceleração de recarga."],
  SN_FALCONASSAULT: ["Assalto do Falcão", "O falcão atinge o alvo 5 vezes."],
  SN_WINDWALK: ["Caminho do Vento", "Por 8 segundos, ganhe 15% de velocidade de movimento e 10% de chance de esquiva."],
  HT_ANKLESNARE: ["Armadilha Escorregadia", "Coloca uma armadilha sob o alvo. Atordoa inimigos comuns por 1 s e reduz a velocidade deles em 50% por 1,8 s."],
  HT_FREEZINGTRAP: ["Armadilha Congelante", "Emite 2 pulsos que congelam inimigos comuns por 1 s e reduzem a velocidade dos inimigos por 1,2 s."],
  SN_SHARPSHOOTING: ["Tiro Preciso", "Dispara uma flecha que perfura todos os inimigos em linha reta, com 15 pontos percentuais extras de chance de crítico."],
  SN_SIGHT: ["Visão Real", "Por 7 segundos, ganhe 10 pontos percentuais de chance de crítico e 15% de dano crítico."],
  CG_MARIONETTE: ["Controle de Marionete", "Atordoa um alvo comum por 1,1 s. Atinge a posição dele 2 vezes com intervalo de 0,65 s, causando dano aos inimigos próximos."],
  BA_FROSTJOKE: ["Piada Infame", "Uma piada de arrepiar atinge os inimigos próximos e congela inimigos comuns por 1 segundo."],
  CG_MOONLIT: ["Bênção de Luar", "Cria uma área de apresentação. Três ondas causam dano e afastam inimigos comuns."],
  CG_HERMODE: ["Bastão de Hermod", "Cria uma proteção que reduz o dano recebido em 20% por 5 segundos."],
  CG_TAROTCARD: ["Destino nas Cartas", "Sorteia um de 3 efeitos com chances iguais. Causa 135% de dano, 90% de dano com lentidão de 50% por 2 segundos ou 90% de dano com empurrão."],
  CG_SPECIALSINGER: ["Cantor Especial", "A apresentação concede 15% de dano e 10 de aceleração por 8 segundos."],
  HP_ASSUMPTIO: ["Assumptio", "Quando inimigos se aproximam, ganhe 30 pontos percentuais de redução de dano por 5 segundos. Acumula com outras reduções até o limite do jogo."],
  HP_BASILICA: ["Basílica", "Consagra a área próxima. Três pulsos causam dano e reduzem a velocidade dos inimigos."],
  HP_MEDITATIO: ["Meditatio", "Recupera 10% de HP e regenera 0,5% do HP máximo por segundo durante 6 segundos."],
  PR_LEXAETERNA: ["Lex Aeterna", "Marca um grupo por 4 segundos. Inimigos comuns recebem 18% a mais de dano e chefes, 10%."],
  HP_MANARECHARGE: ["Recuperação de Mana", "Concede 20 de aceleração por 7 segundos."],
  PR_GLORIA: ["Glória", "Por 7 segundos, ganhe 10 pontos percentuais de chance de crítico e 10% de dano crítico."],
  CH_SOULCOLLECT: ["Zen", "Durante 10 segundos, os próximos 3 ataques compatíveis atingem um alvo adicional."],
  MO_INVESTIGATE: ["Impacto Psíquico", "Desfere um golpe potente contra um inimigo. Chefes recebem 25% a mais de dano."],
  CH_TIGERFIST: ["Punho do Tigre", "Golpeia um alvo próximo e causa 65% do dano ao redor. Inimigos comuns atingidos ficam atordoados por 1,4 s."],
  CH_CHAINCRUSH: ["Combo Esmagador", "Desfere 5 golpes e um golpe final mais forte."],
  CH_PALMSTRIKE: ["Palma em Fúria", "Uma pancada com a palma da mão causa dano e empurra os inimigos próximos."],
  MO_STEELBODY: ["Corpo Fechado", "Por 5 segundos, ganhe 25 pontos percentuais de redução de dano e 6 de armadura."],
  ASC_BREAKER: ["Destruidor de Almas", "Uma lâmina de poder físico e mágico explode no alvo e causa 40% do dano aos inimigos ao redor."],
  ASC_KATAR: ["Perícia Avançada com Katar", "Por 8 segundos, ganhe 12% de dano e 8 pontos percentuais de chance de crítico."],
  ASC_EDP: ["Encantar com Veneno Mortal", "Aumenta o dano em 30% por 6 segundos."],
  ASC_CDP: ["Criar Veneno Mortal", "Cria uma poça de veneno sob o alvo. Três pulsos causam dano e envenenam os inimigos."],
  ASC_METEORASSAULT: ["Impacto Meteoro", "Atinge inimigos ao redor e atordoa inimigos comuns por 0,8 s."],
  AS_POISONREACT: ["Refletir Veneno", "Por 6 segundos, ao sofrer um golpe, revide com dano de veneno igual a 25% do ataque base do agressor."],
  RG_CLOSECONFINE: ["Confinamento", "Imobiliza inimigos comuns ao redor por 1,2 s e reduz a velocidade dos inimigos em 50% por 1,8 s."],
  ST_REJECTSWORD: ["Rejeitar Espada", "Por 5 segundos, reduza o dano recebido em 12% e reflita 35% do dano base do agressor ao sofrer um golpe."],
  ST_FULLSTRIP: ["Remoção Total", "Marca os alvos por 4 segundos. Inimigos comuns recebem 15% a mais de dano e chefes, 8%."],
  ST_PRESERVE: ["Preservar", "Repete uma habilidade de ataque aprendida com 65% da potência. Usa um golpe direto até você aprender outro ataque."],
  ST_CHASEWALK: ["Espreitar", "Oculta você por 3 segundos e aumenta a velocidade de movimento em 20%."],
  RG_STRIPARMOR: ["Remover Armadura", "Expõe um grupo por 4 segundos. Inimigos comuns recebem 10% a mais de dano e chefes, 6%."],
  WS_CARTTERMINATION: ["Choque do Carrinho", "Esmaga o alvo com o carrinho. O alvo central recebe 50% a mais de dano."],
  WS_CARTBOOST: ["Impulso no Carrinho", "Por 7 segundos, ganhe 20% de velocidade de movimento e 10 de aceleração."],
  WS_MELTDOWN: ["Golpe Estilhaçante", "Atinge os inimigos ao redor e reduz o ataque deles em 20% por 4 segundos."],
  BS_HAMMERFALL: ["Martelo de Thor", "Golpeia o chão, causa dano aos inimigos ao redor e atordoa os comuns por 1,3 s."],
  WS_WEAPONREFINE: ["Refinar Arma", "Aprimora a arma em combate. Por 8 segundos, ganhe 8 pontos percentuais de chance de crítico e 20% de dano crítico."],
  WS_OVERTHRUSTMAX: ["Força Violentíssima", "Aumenta o dano em 30% por 7 segundos."],
  CR_ACIDDEMONSTRATION: ["Bomba Ácida", "O explosivo causa 150% de dano inicial a elites e chefes. A poça de ácido atinge 3 vezes com 32% de dano por golpe em intervalos de 0,6 s."],
  AM_SPHEREMINE: ["Invocar Esfera Marinha", "Cria um explosivo vivo sob o alvo. Ele explode após 0,7 s e empurra inimigos comuns."],
  CR_CULTIVATION: ["Cultivar Planta", "Cultiva uma área de esporos. Quatro pulsos causam dano e envenenam os inimigos."],
  AM_BERSERKPITCHER: ["Arremessar Poção da Fúria Selvagem", "Uma poção de combate concede 20 de aceleração e 10% de dano por 7 segundos."],
  CR_SLIMPITCHER: ["Arremessar Poção Compacta", "Cura você e os aliados próximos. A cura começa em 12% do HP máximo e pode chegar ao dobro."],
  CR_FULLPROTECTION: ["Proteção Química Total", "Por 6 segundos, ganhe 18% de redução de dano e 3 de armadura."],
};

const byId = new Map([...Object.values(skills), ...additionalSkills].map(skill => [
  skill.id, { ...skill, name: [Array.isArray(skill.name) ? skill.name[0] : skill.name,
    ORIGINAL_ADVANCED_SKILL_NAMES[skill.source], skillsPtBR[skill.source]?.[0]],
    description: [...skill.description, skillsPtBR[skill.source]?.[1]] },
]));

const skillGroups = {
  lord_knight: ["advanced_concentration", "advanced_tension_relax", "advanced_spiral", "advanced_aura_blade", "advanced_parrying", "advanced_berserk"],
  paladin: ["advanced_martyr", "advanced_defender", "advanced_pressure", "advanced_gospel", "advanced_shield_chain", "advanced_reflect_shield"],
  high_wizard: ["advanced_magic_power", "advanced_ganbantein", "advanced_gravity", "advanced_napalm_vulcan", "advanced_magic_crasher", "advanced_soul_drain"],
  professor: ["advanced_fog", "advanced_spider_web", "advanced_soul_burn", "advanced_mind_breaker", "advanced_double_casting", "advanced_memorize"],
  sniper: ["advanced_falcon_assault", "advanced_wind_walk", "advanced_ankle_snare", "advanced_freezing_trap", "advanced_sharpshot", "advanced_true_sight"],
  clown: ["advanced_marionette", "advanced_frost_joke", "advanced_moonlit", "advanced_hermode", "advanced_tarot", "advanced_special_singer"],
  gypsy: ["advanced_marionette", "advanced_scream", "advanced_moonlit", "advanced_hermode", "advanced_tarot", "advanced_special_singer"],
  high_priest: ["advanced_assumptio", "advanced_basilica", "advanced_meditatio", "advanced_lex_aeterna", "advanced_mana_recharge", "advanced_gloria"],
  champion: ["advanced_zen", "advanced_investigate", "advanced_glacier_fist", "advanced_chain_crush", "advanced_palm_strike", "advanced_steel_body"],
  assassin_cross: ["advanced_soul_rend", "advanced_katar_mastery", "advanced_deadly_poison", "advanced_create_poison", "advanced_meteor_assault", "advanced_poison_react"],
  stalker: ["advanced_close_confine", "advanced_reject_sword", "advanced_full_strip", "advanced_preserve", "advanced_chase_walk", "advanced_strip_armor"],
  whitesmith: ["advanced_cart_termination", "advanced_cart_boost", "advanced_shatter", "advanced_hammer_fall", "advanced_weapon_refine", "advanced_overthrust_max"],
  creator: ["advanced_acid_bomb", "advanced_sphere_mine", "advanced_cultivation", "advanced_berserk_pitcher", "advanced_slim_pitcher", "advanced_full_protection"],
};

// Two early nodes in each existing specialization, with shared performer skills kept in the same branch.
for (const ids of Object.values(skillGroups)) {
  ids.forEach((id,index)=>Object.assign(byId.get(id), { branch: Math.floor(index / 2), row: index % 2 }));
}

export const isAdvancedSkill = id => byId.has(id);

export function skillCardDamageMultiplier(game, hit, secondJobSkills) {
  // Final hits (e.g. critical splash) already include the original hit's damage.
  if (!hit.src || hit.final) return 1;
  const advanced = isAdvancedSkill(hit.src);
  if (!advanced && !secondJobSkills.has(hit.src)) return 1;

  // Rank starts at 1. Each upgrade adds one rank, even past the skill level cap.
  const weapon = game.weapons.find(w => w.id === hit.src);
  const cards = Math.min(10, Math.max(0, (weapon?.rank ?? weapon?.level ?? 1) - 1));
  return 1 + (advanced ? 0.50 : 0.25) * (0.2 + 0.08 * cards);
}

export function advancedSkillFor(character) {
  return hasGlastAdvancement(character) ? byId.get(skills[character.advancedJob].id) : undefined;
}

export function advancedSkillsFor(character) {
  return hasGlastAdvancement(character) ? skillGroups[character.advancedJob].map(id => byId.get(id)) : [];
}

const talentId = skill => `${skill.id}.mastery`;

export function advancedTalentIdFor(character) {
  const skill = advancedSkillFor(character);
  return skill && talentId(skill);
}

export function advancedTalentIdsFor(character) {
  return advancedSkillsFor(character).map(talentId);
}

export function registerAdvancedTalents(registry, jobs, text) {
  for (const { id: job } of jobs) {
    const column = Math.max(4, ...Object.values(registry).filter(talent=>talent.job===job&&!talent.advanced)
      .map(talent=>Math.ceil(talent.col)+1));
    for (const gender of job === "bard" ? ["m", "f"] : ["m"]) {
      const advancement = glastAdvancement({ job, look: { gender } });
      if (!advancement) continue;
      for (const skill of advancedSkillsFor({ job, look: { gender }, advancedJob: advancement.id })) {
        const ward = skill.type === "buff";
        const id = talentId(skill);
        registry[id] = {
          id, job, advanced: true, branch: skill.branch, row: skill.row, col: column, icon: skill.icon, maxRank: 5,
          get name() { return text(...skill.name); },
          mod: { skill: skill.id, per: ward ? { duration: 0.1, cd: 0.03 } : { dmg: 0.08, cd: 0.03 } },
          desc(rank) {
            const bonus = (ward ? 10 : 8) * rank;
            const skillName = text(...skill.name);
            return text(
              `${ward ? "Duration" : skill.healing ? "Healing power" : "Damage"} +${bonus}% and cooldown haste +${3 * rank} for ${skillName}.`,
              `「${skillName}」${ward ? "持續時間" : skill.healing ? "治療威力" : "傷害"} +${bonus}%，冷卻加速 +${3 * rank}。`,
              `${skillName} · ${ward ? "Duração" : skill.healing ? "Poder de cura" : "Dano"} +${bonus}% e aceleração de recarga +${3 * rank}.`,
            );
          },
        };
      }
    }
  }
}

function canHit(game, origin, enemy) {
  return !enemy.dead && !enemy.removed && enemy.hiddenUntil <= game.time &&
    (!game.walk || game.walk.lineClear(origin.x, origin.y, enemy.x, enemy.y));
}

function nearestVisible(game, range) {
  let nearest = null;
  let distance = range ** 2;
  const player = game.player;
  for (const enemy of game.enemiesInRadius(player.x, player.y, range)) {
    const squared = (enemy.x - player.x) ** 2 + (enemy.y - player.y) ** 2;
    if (squared >= distance || !canHit(game, player, enemy)) continue;
    nearest = enemy;
    distance = squared;
  }
  return nearest;
}

export function registerAdvancedSkills(registry, Weapon, { text, ring, decal, sound, random }) {
  class AdvancedWeapon extends Weapon {
    constructor(skill) {
      super(skill.id);
      this.skill = skill;
      this.type = skill.type;
      this.tags = skill.tags;
      this.element = skill.tags.at(-1);
      this.castTime = skill.castTime ?? 0;
      this.castKind = skill.radius ? "area" : "single";
      this.noRepeat = skill.healing || skill.noRepeat || false;
      if (skill.damage) {
        this.cfg = { dmg: level => skill.damage * (1 + 0.16 * (level - 1)) };
        this.dmgScale = advancedDamageScale(skill.id);
      }
    }

    aspects() {
      if (this.type === "buff") return ["cd", "duration"];
      return this.skill.radius || this.skill.width ? ["dmg", "cd", "area"] : ["dmg", "cd"];
    }

    cooldown() {
      return this.skill.cooldown;
    }

    usesTargetCharge() {
      return this.type === "single";
    }

    aim(game) {
      const { skill } = this;
      if (skill.canCast && !skill.canCast(game)) return null;
      if (skill.healing) {
        const radius = skill.radius * game.stats.areaMult * (1 + this.mod(game).area);
        if (game.hp >= game.stats.maxHp * 0.8 && !hasInjuredPartyMate(game, radius)) return null;
      }
      const enemy = nearestVisible(game, skill.range);
      if (!enemy && !(skill.self && skill.allowWithoutEnemy)) return null;
      if (skill.self) return { kind: "self", r: skill.radius ?? 0 };
      if (skill.ground) return { kind: "ground", x: enemy.x, y: enemy.y, r: skill.radius };
      return { kind: "enemy", e: enemy, all: [enemy] };
    }

    onPlayerHit(game, enemy) {
      if (!this.skill.reflect || !enemy || enemy.dead || game.buffValue("advancedReject") <= 0) return;
      game.damageEnemy(enemy, enemy.damage * this.skill.reflect, {
        src: this.id, fromX: game.player.x, fromY: game.player.y,
      });
    }

    fire(game, aim = null, visualOnly = false) {
      const { skill } = this;
      aim ??= visualOnly ? null : this.aim(game);
      if (!aim || (!visualOnly && skill.canCast && !skill.canCast(game))) return false;
      const enemy = aim.kind === "enemy" ? aim.e : null;
      if (!visualOnly && enemy && !canHit(game, game.player, enemy)) return false;
      const source = aim.kind === "ground" ? aim : enemy ?? game.player;
      const point = { x: source.x, y: source.y };
      const origin = { x: game.player.x, y: game.player.y };
      const mod = this.mod(game);
      const extraCount = this.type === "single" ? Math.max(0, Math.floor(mod.count + mod.targets)) : 0;
      const extraTargets = extraCount > 0 ? game.enemiesInRadius(origin.x, origin.y, skill.range)
        .filter(target => target !== enemy && canHit(game, origin, target))
        .sort((a, b) => Math.hypot(a.x - origin.x, a.y - origin.y) - Math.hypot(b.x - origin.x, b.y - origin.y))
        .slice(0, extraCount) : [];
      const scale = game.stats.areaMult * (1 + mod.area);
      const radius = (skill.radius ?? 0) * scale;
      const damage = (this.cfg?.dmg(this.level) ?? 0) * (1 + mod.dmg);
      this.shot = aim;
      if (aim.kind !== "self") {
        game.player.facingX = point.x - origin.x;
        game.player.facingY = point.y - origin.y;
      }
      game.player.cast();
      sound(skill.sound);

      const show = (at, size) => {
        if (game.fxRoom()) ring(game, at, size, skill.color, 340);
      };
      const duration = (skill.duration ?? 0) * (1 + mod.duration);
      const buff = effects => {
        show(origin, 65);
        if (visualOnly) return;
        for (const [key, value] of Object.entries(effects)) game.addBuff(key, value, duration, this.id);
      };
      const charge = (key, count) => {
        show(origin, 60);
        if (visualOnly) return;
        game.addChargeBuff(key, count, this.id, count);
        game.buffs.get(key).until = game.time + duration;
      };
      const heal = ratio => {
        show(origin, radius);
        if (visualOnly) return;
        const amount = skillHealing(game, game.stats.maxHp * ratio * Math.min(2, 1 + mod.dmg));
        game.healPlayer(amount);
        sharePartyHealingZone(game, this.id, origin.x, origin.y, radius, amount);
      };
      const imitate = () => {
        if (visualOnly) return false;
        const copied = game.weapons.find(weapon => weapon.id !== game.basicAttack &&
          !isAdvancedSkill(weapon.id) && weapon.type !== "buff" && weapon.cfg?.dmg);
        if (!copied) return false;
        const copiedAim = copied.aim(game);
        if (!copiedAim) return false;
        // Transfer Preserve's mastery/upgrades while retaining the copied skill's own attack power.
        const power = this.power(game);
        const strength = power > 0 && skill.damage > 0 ? damage / (skill.damage * power) : 0;
        const boost = 0.65 * strength, previousPoisonScale = copied.poisonPowerScale;
        copied.poisonPowerScale = boost;
        try { copied.fireBoosted(game, copiedAim, boost); }
        finally {
          if (previousPoisonScale === undefined) delete copied.poisonPowerScale;
          else copied.poisonPowerScale = previousPoisonScale;
        }
        return true;
      };
      const hit = (target, ratio, status, from = origin) => {
        if (visualOnly) return;
        const targets = target === enemy ? [target, ...extraTargets] : [target];
        for (const recipient of targets) {
          if (canHit(game, from, recipient)) {
            let impactFrom = from;
            if (status?.knock && Math.hypot(recipient.x - from.x, recipient.y - from.y) < 1e-6) {
              impactFrom = origin;
              if (Math.hypot(recipient.x - origin.x, recipient.y - origin.y) < 1e-6) {
                const dx = game.player.facingX || 0, dy = game.player.facingY || 0;
                impactFrom = { x: recipient.x - (dx || dy ? dx : 1), y: recipient.y - dy };
              }
            }
            game.damageEnemy(recipient, damage * ratio, {
              ...mod.hit, ...status, fromX: impactFrom.x, fromY: impactFrom.y,
            });
          }
        }
      };
      const repeat = (count, spacing, pulse, delay = 0) => {
        for (let index = 0; index < count; index++) {
          const time = index * spacing + delay;
          if (!time) pulse(index);
          else if (!visualOnly) game.schedule(time, () => {
            if (!game.player.dead) pulse(index);
          });
        }
      };
      const area = (at, ratio, status = {}, flash = true) => {
        if (flash) show(at, radius);
        if (visualOnly) return;
        for (const target of game.enemiesInRadius(at.x, at.y, radius)) {
          hit(target, ratio(target), typeof status === "function" ? status(target) : status, at);
        }
      };
      const field = (at, count, spacing, ratio, status = {}, delay = 0) => {
        const duration = (count - 1) * spacing + delay + 0.35;
        decal(game, { kind: "circle", ...at, r: radius }, skill.color, duration);
        if (!visualOnly) repeat(count, spacing, () => area(at, () => ratio, status, false), delay);
      };
      const line = (at, status) => {
        const dx = at.x - origin.x, dy = at.y - origin.y;
        const angle = dx || dy ? Math.atan2(dy, dx) : Math.atan2(game.player.facingY, game.player.facingX);
        const cos = Math.cos(angle), sin = Math.sin(angle);
        const { length } = skill, width = skill.width * scale;
        decal(game, { kind: "line", ...origin, ang: angle, len: length, w: width }, skill.color, 0.3);
        if (visualOnly) return;
        for (const target of game.enemiesInRadius(origin.x, origin.y, Math.hypot(length, width / 2))) {
          const x = target.x - origin.x, y = target.y - origin.y;
          const forward = x * cos + y * sin, side = Math.abs(y * cos - x * sin);
          if (forward >= 0 && forward <= length && side <= width / 2 + target.def.radius * 0.5) {
            hit(target, 1, status);
          }
        }
      };
      skill.cast({ game, id: this.id, duration,
        enemy, point, show, hit, repeat, area, field, line, buff, charge, heal, imitate, random, visualOnly });
      return true;
    }
  }

  for (const skill of byId.values()) {
    registry[skill.id] = {
      id: skill.id, icon: skill.icon, kind: "weapon", type: skill.type, tags: skill.tags, maxLevel: 8,
      get name() { return text(...skill.name); },
      desc: () => text(...skill.description),
      details() {
        const categories = [
          ["hybrid", "Hybrid damage", "物魔混合", "Dano híbrido"],
          ["magic", "Magic damage", "魔法", "Dano mágico"],
          ["melee", "Melee physical", "近戰物理", "Dano físico corpo a corpo"],
          ["physical", "Ranged physical", "遠距物理", "Dano físico à distância"],
        ];
        const category = categories.find(([tag]) => skill.tags.includes(tag));
        const kind = skill.healing ? text("Healing", "治療", "Cura") : skill.type === "buff"
          ? text("Support", "輔助", "Suporte") : text(...category.slice(1));
        const facts = [kind];
        if (skill.damage) {
          const elements = {
            neutral: ["Neutral", "無屬性", "Neutro"], holy: ["Holy", "聖屬性", "Sagrado"], water: ["Water", "水屬性", "Água"],
            ghost: ["Ghost", "念屬性", "Fantasma"], poison: ["Poison", "毒屬性", "Veneno"],
          };
          facts.push(text(...elements[skill.tags.at(-1)]));
          const damage = Math.round(skill.damage * advancedDamageScale(skill.id) * 10) / 10;
          facts.push(text(`Base hit damage ${damage}`, `單次基礎傷害 ${damage}`, `Dano base por golpe: ${damage}`));
        }
        facts.push(text(`Base cooldown ${skill.cooldown} s`, `基礎冷卻 ${skill.cooldown} 秒`, `Recarga base: ${skill.cooldown} s`));
        facts.push(skill.castTime
          ? text(`Base cast time ${skill.castTime} s`, `基礎詠唱 ${skill.castTime} 秒`, `Conjuração base: ${skill.castTime} s`)
          : text("Instant cast", "瞬發", "Conjuração instantânea"));
        return facts.join(" · ");
      },
      create: () => new AdvancedWeapon(skill),
    };
  }
}
