import { SONIC_BLOW_ON_HIT } from "./standalone-card-triggers.js";

// Glast Heim Castle (Lv 52–56): the stage after Labyrinth Forest. It plays on the
// client's own Glast Heim Churchyard (gl_chyard), Dark Lord's floor, with its BGM.
// Skeletons and zombies from earlier stages open the waves; Ghoul, Wraith and
// Khalitzburg, with their own client sprites and sounds, take over in the later ones.
export const GLAST_HEIM_WAVES = Object.freeze([
  { from: 0, to: 90, pool: ["skeleton", "zombie", "whisper"], perSecond: 1.2, maxAlive: 55 },
  { from: 90, to: 180, pool: ["skeleton", "skel_soldier", "zombie", "ghoul"], perSecond: 2, maxAlive: 97 },
  { from: 180, to: 330, pool: ["skel_soldier", "skel_archer", "ghoul", "wraith"], perSecond: 2.8, maxAlive: 138 },
  { from: 330, to: 480, pool: ["ghoul", "wraith", "skel_archer", "khalitzburg", "skel_soldier"], perSecond: 3.6, maxAlive: 193 },
  { from: 480, to: 600, pool: ["khalitzburg", "wraith", "ghoul", "skel_archer", "whisper"], perSecond: 4.6, maxAlive: 248 },
  { from: 600, to: 720, pool: ["khalitzburg", "wraith", "ghoul", "skel_archer", "skel_soldier"], perSecond: 5.6, maxAlive: 300 },
].map(wave => Object.freeze({ ...wave, pool: Object.freeze(wave.pool) })));

// Base EXP halves for every level the character is above the monster. Whisper
// (Lv 14) and the skeletons and zombies (Lv 26–27) keep those native levels on
// other stages, so here they count at the stage's Lv 52–56, in the order of
// their native levels. Monster strength comes from the stage's own scaling.
export const GLAST_HEIM_MOB_LEVELS = Object.freeze({
  whisper: 52, zombie: 52, skeleton: 53, skel_archer: 53, skel_soldier: 54, ghoul: 54, wraith: 55, khalitzburg: 56,
});

// Use the 3- and 6-minute encounter stats before difficulty scaling. HP here
// already includes the expedition adjustment. Shared monsters on other maps
// retain their native stats, skills and drops.
export const GLAST_HEIM_MINI_STATS = Object.freeze({
  skeleton_general: Object.freeze({ level: 54, hp: 1_400_000, damage: 94 }),
  abysmal_knight: Object.freeze({ level: 55, hp: 1_700_000, damage: 97 }),
});

// The southern hall of gl_knt01. Separate combat IDs keep the earlier
// Clock Tower and Churchyard encounters (including their drops) unchanged.
export const KNIGHTS_ID = "gl_knt01";
export const KNIGHTS_NAME = "Caballería de Glast Heim 1F";
export const KNIGHTS_HINT = "Esquiva las lanzas de lado o en diagonal si se cruzan. Sal de los círculos antes de que caigan los meteoros.";

export const ALICE_EGG = 9027;
export const ALICE_PET = Object.freeze({
  petName: "Alice",
  scale: .7,
  fixedEggChance: .01,
});
export const ALIZA_EGG = 9120;
export const ALIZA_PET = Object.freeze({
  petName: "Aliza",
  scale: .7,
  loyaltyOnly: true,
});
// Only the MVP of Glast Heim Prison 2F drops it, at the shared 1% boss egg rate.
export const ZEALOTUS_EGG = 9026;
export const ZEALOTUS_PET = Object.freeze({
  petName: "Zealotus",
  scale: .7,
});

export const KNIGHTS_MONSTERS = [
  { id: "hall_rideword", name: "Hall Rideword", sprite: "rideword", level: 68, hp: 2770, speed: 148, damage: 36, exp: 18, radius: 15 },
  { id: "raydric", name: "Raydric", level: 69, hp: 4430, speed: 109, damage: 44, exp: 22, radius: 19 },
  { id: "raydric_archer", name: "Raydric Archer", level: 69, hp: 2880, speed: 98, damage: 38, exp: 20, radius: 17,
    ranged: { range: 360, cd: 4.2, warn: 0, windup: .35, radius: 0, fx: "fx_arrow", arrow: 560 } },
  { id: "alice", name: "Alice", level: 70, hp: 3460, speed: 138, damage: 39, exp: 21, radius: 16 },
  { id: "hall_khalitzburg", name: "Hall Khalitzburg", sprite: "khalitzburg", level: 71, hp: 5100, speed: 98, damage: 46, exp: 24, radius: 20, undead: true },
  { id: "whisper_boss", name: "Giant Whisper", level: 70, hp: 2695000, speed: 126, damage: 122, exp: 1450, radius: 29, scale: 1.45, boss: "mini" },
  { id: "mighty_raydric", name: "Mighty Raydric", sprite: "raydric", level: 71, hp: 3410000, speed: 115, damage: 141, exp: 1800, radius: 30, scale: 1.65, boss: "mini",
    bossMelee: { reach: 40, interval: 1.45, multiplier: .3, impact: 7/13 } },
  { id: "dark_illusion", name: "Dark Illusion", level: 72, hp: 6780000, speed: 118, damage: 166, exp: 4600, radius: 42, scale: 1.35, boss: "mvp", undead: true, lootRolls: 2,
    bossMelee: { reach: 40, interval: 1.6, multiplier: .32, impact: 36/57 } },
];

export const KNIGHTS_TRAITS = {
  hall_rideword: ["formless", "neutral", "small"], raydric: ["demihuman", "shadow", "large"],
  raydric_archer: ["demon", "shadow", "medium"], alice: ["demihuman", "neutral", "medium"],
  hall_khalitzburg: ["undead", "undead", "large"], whisper_boss: ["demon", "ghost", "small"],
  mighty_raydric: ["demihuman", "shadow", "large"], dark_illusion: ["demon", "undead", "large"],
};

export const KNIGHTS_STAGE = {
  map: KNIGHTS_ID, bgm: "glast", runLength: 720, mvpTime: 180, jobCap: 100, jobExp: 4, mobExp: 3.15,
  syncWaveStats: true,
  // At opposite ends of the central aisle, in local north-up GAT cells.
  start: [74, 102], mvpAt: [74, 50],
  waves: [
    { from: 0, to: 90, pool: ["raydric", "hall_rideword"], perSecond: 1.5, maxAlive: 66 },
    { from: 90, to: 180, pool: ["raydric", "hall_rideword", "raydric", "raydric_archer"], perSecond: 2.2, maxAlive: 104 },
    { from: 180, to: 360, pool: ["raydric", "hall_khalitzburg", "hall_rideword", "raydric_archer"], perSecond: 3, maxAlive: 150 },
    { from: 360, to: 480, pool: ["raydric", "hall_khalitzburg", "raydric_archer", "raydric"], perSecond: 3.9, maxAlive: 205 },
    { from: 480, to: 720, pool: ["hall_khalitzburg", "hall_rideword", "raydric", "raydric_archer", "hall_khalitzburg"], perSecond: 4.5, maxAlive: 230 },
  ],
  // The opening ring and hordes draw from the union of all wave pools.
  rareMob: { id: "alice", t: 270, chance: .2 },
  bosses: [{ t: 180, id: "whisper_boss" }, { t: 360, id: "mighty_raydric" }, { t: 540, id: "dark_illusion" }],
  mobCurve: { like: "payon_cave", mult: 1.3 * 1.15 * 1.1 * 1.12 ** 8, hpMult: 1.21 },
  ramp: { hp: .104, damage: .3, gems: .25, full: 450, early: { hp: .24, until: 60 } },
  climb: 2.059, hpClimb: 2.091, mobHp: .791, mobAtk: .857, mobDmg: .75, gemExp: 1.38,
};

export const KNIGHTS_GEAR = {
  hall_rideword: [{ id: 2367, rate: 20 }, { id: 2679, rate: 10 }],
  raydric: [{ id: 2507, rate: 20 }, { id: 2614, rate: 10 }],
  raydric_archer: [{ id: 2515, rate: 20 }, { id: 2678, rate: 10 }],
  alice: [{ id: 2418, rate: 20 }, { id: 2679, rate: 10 }],
  hall_khalitzburg: [{ id: 2353, rate: 20 }, { id: 2614, rate: 10 }],
  whisper_boss: [{ id: 2509, rate: 200 }, { id: 1648, rate: 150 }, { id: 2616, rate: 100 }],
  mighty_raydric: [{ id: 1166, rate: 200 }, { id: 2108, rate: 150 }, { id: 1722, rate: 100 }],
  dark_illusion: [{ id: 1477, rate: 250 }, { id: 1189, rate: 200 }, { id: 2114, rate: 150 }, { id: 2615, rate: 100 }],
};

// The walled cell block in the middle of Glast Heim Underprison F2 (gl_prison1),
// one step above the Chivalry hall. Hunter Fly and Cramp reuse their Labyrinth
// and field sheets under separate combat IDs, so those stages keep their stats.
export const PRISON_ID = "gl_prison1";
export const PRISON_NAME = "Prisión subterránea de Glast Heim 2F";
export const PRISON_HINT = "Sal del cono antes del latigazo de Zealotus y colócate entre las cadenas que lanza a su alrededor.";

export const PRISON_MONSTERS = [
  { id: "skel_prisoner", name: "Skeleton Prisoner", level: 72, hp: 4300, speed: 100, damage: 42, exp: 21, radius: 18, undead: true },
  { id: "zombie_prisoner", name: "Zombie Prisoner", level: 72, hp: 4900, speed: 80, damage: 45, exp: 22, radius: 18, undead: true },
  { id: "prison_cramp", name: "Prison Cramp", sprite: "cramp", level: 72, hp: 2300, speed: 150, damage: 33, exp: 17, radius: 14 },
  { id: "prison_hunter_fly", name: "Prison Hunter Fly", sprite: "hunter_fly", level: 73, hp: 2650, speed: 152, damage: 37, exp: 19, radius: 13 },
  { id: "injustice", name: "Injustice", level: 73, hp: 4500, speed: 112, damage: 46, exp: 23, radius: 18, undead: true },
  { id: "rybio", name: "Rybio", level: 74, hp: 4100, speed: 124, damage: 45, exp: 23, radius: 19 },
  { id: "phendark", name: "Phendark", level: 75, hp: 5400, speed: 100, damage: 49, exp: 25, radius: 21 },
  { id: "rybio_boss", name: "Rybio", sprite: "rybio", level: 74, hp: 2_900_000, speed: 118, damage: 128, exp: 1550, radius: 30, scale: 1.6, boss: "mini" },
  { id: "injustice_boss", name: "Injustice", sprite: "injustice", level: 75, hp: 3_600_000, speed: 120, damage: 147, exp: 1900, radius: 32, scale: 1.6, boss: "mini", undead: true },
  { id: "zealotus", name: "Zealotus", level: 76, hp: 7_200_000, speed: 132, damage: 172, exp: 4900, radius: 36, scale: 1.8, boss: "mvp", lootRolls: 2 },
];

export const PRISON_TRAITS = {
  skel_prisoner: ["undead", "undead", "medium"], zombie_prisoner: ["undead", "undead", "medium"],
  prison_cramp: ["brute", "poison", "small"], prison_hunter_fly: ["insect", "wind", "small"],
  injustice: ["undead", "shadow", "medium"], rybio: ["demon", "neutral", "large"],
  phendark: ["demihuman", "neutral", "large"], zealotus: ["demihuman", "neutral", "medium"],
  rybio_boss: ["demon", "neutral", "large"], injustice_boss: ["undead", "shadow", "large"],
};

export const PRISON_STAGE = {
  map: PRISON_ID, bgm: "glast", runLength: 720, mvpTime: 180, jobCap: 100, jobExp: 4, mobExp: 3.4,
  syncWaveStats: true,
  // The south entrance of the yard and the open ground below the north cells,
  // in local north-up GAT cells.
  start: [52, 92], mvpAt: [52, 40],
  waves: [
    { from: 0, to: 90, pool: ["skel_prisoner", "zombie_prisoner", "prison_cramp"], perSecond: 1.5, maxAlive: 66 },
    { from: 90, to: 180, pool: ["skel_prisoner", "zombie_prisoner", "injustice", "prison_cramp"], perSecond: 2.2, maxAlive: 104 },
    { from: 180, to: 360, pool: ["injustice", "skel_prisoner", "rybio", "prison_hunter_fly"], perSecond: 3, maxAlive: 150 },
    { from: 360, to: 480, pool: ["injustice", "rybio", "phendark", "prison_hunter_fly", "skel_prisoner"], perSecond: 3.9, maxAlive: 205 },
    { from: 480, to: 720, pool: ["phendark", "injustice", "rybio", "zombie_prisoner", "phendark"], perSecond: 4.5, maxAlive: 230 },
  ],
  bosses: [{ t: 180, id: "rybio_boss" }, { t: 360, id: "injustice_boss" }, { t: 540, id: "zealotus" }],
  mobCurve: { like: "payon_cave", mult: 1.3 * 1.15 * 1.1 * 1.12 ** 9, hpMult: 1.331 },
  ramp: { hp: .104, damage: .3, gems: .25, full: 450, early: { hp: .24, until: 60 } },
  climb: 2.059, hpClimb: 2.091, mobHp: .791, mobAtk: .857, mobDmg: .75, gemExp: 1.38,
};

// Gear the other tier 4 stages lack: one-handed swords, spears and axes, whips
// and instruments, revolvers, books, and middle and lower headgear. A tier 4
// piece can also roll second job skills, whatever stage first dropped it.
export const PRISON_GEAR = {
  skel_prisoner: [{ id: 1416, rate: 30 }, { id: 2288, rate: 15 }],
  zombie_prisoner: [{ id: 1304, rate: 30 }, { id: 2212, rate: 15 }],
  prison_cramp: [{ id: 13104, rate: 30 }, { id: 2292, rate: 15 }],
  prison_hunter_fly: [{ id: 2286, rate: 15 }, { id: 5089, rate: 15 }],
  injustice: [{ id: 1135, rate: 30 }, { id: 5113, rate: 15 }],
  rybio: [{ id: 1555, rate: 30 }, { id: 2297, rate: 15 }],
  phendark: [{ id: 1954, rate: 25 }, { id: 1905, rate: 25 }],
  rybio_boss: [{ id: 1131, rate: 200 }, { id: 1913, rate: 150 }, { id: 5090, rate: 100 }],
  injustice_boss: [{ id: 1133, rate: 200 }, { id: 1416, rate: 150 }, { id: 2268, rate: 100 }],
  zealotus: [{ id: 1964, rate: 250 }, { id: 1138, rate: 200 }, { id: 1416, rate: 150 }, { id: 2263, rate: 100 }],
};

// The borrowed sheets keep their original cards.
export function linkPrisonDrops(drops) {
  drops.prison_cramp = drops.cramp;
  drops.prison_hunter_fly = drops.hunter_fly;
  drops.rybio_boss = drops.rybio;
  drops.injustice_boss = drops.injustice;
}

export const PRISON_STUN = Object.freeze({ chance: .03, seconds: 2, dex: 77, dexFactor: 3 });
export const PRISON_SLEEP = Object.freeze({ chance: .03, seconds: 3 });
// Bards and Dancers have these two attacks in place of Musical Strike and Slinging Arrow.
const performerAttacks = new Set(["arrow_vulcan", "dissonance"]);

export function registerPrisonCards(define, { luk, extra, text }) {
  const percent = amount => Math.round(amount * 100) + "%";
  define(4277, "zealotus", "shield", [
    luk(2), extra("performerDamage", amount => text(
      `Daño de Arrow Vulcan y Dissonance +${percent(amount)}`, `Arrow Vulcan and Dissonance damage +${percent(amount)}`,
      `奧義箭亂舞和不諧和音的傷害 +${percent(amount)}`, `Dano de Vulcão de Flechas e Dissonância +${percent(amount)}`,
      `アローバルカンと不協和音のダメージ +${percent(amount)}`
    ))(.10),
  ]);
  define(4268, "injustice", "weapon", [
    extra("sonicBlowChance", chance => text(
      `${percent(chance)} de probabilidad al golpear con ataques físicos de lanzar Sonic Blow Nv. 1 a ese enemigo.`,
      `${percent(chance)} chance on a physical hit to cast Level 1 Sonic Blow on that enemy.`,
      `物理攻擊命中時，有 ${percent(chance)} 機率對該敵人施展 1 級音速投擲。`,
      `${percent(chance)} de chance ao atingir com ataques físicos de lançar Lâminas Destruidoras Nv. 1 nesse inimigo.`,
      `物理攻撃命中時、${percent(chance)}の確率でその敵にソニックブローLv1を発動。`
    ))(.08),
  ]);
  define(4194, "rybio", "armor", [
    extra("counterStunChance", chance => text(
      `${percent(chance)} de probabilidad al recibir un golpe físico de aturdir al atacante ${PRISON_STUN.seconds} s. Con DEX base ${PRISON_STUN.dex} o más, ${percent(chance * PRISON_STUN.dexFactor)}. No afecta a jefes.`,
      `${percent(chance)} chance when physically hit to stun the attacker for ${PRISON_STUN.seconds} s. ${percent(chance * PRISON_STUN.dexFactor)} at base DEX ${PRISON_STUN.dex} or higher. Bosses are immune.`,
      `受到物理傷害時，有 ${percent(chance)} 機率讓攻擊者昏眩 ${PRISON_STUN.seconds} 秒。基本 DEX 達 ${PRISON_STUN.dex} 時提高為 ${percent(chance * PRISON_STUN.dexFactor)}。對頭目無效。`,
      `${percent(chance)} de chance ao receber um golpe físico de atordoar o atacante por ${PRISON_STUN.seconds} s. Com DEX base ${PRISON_STUN.dex} ou mais, ${percent(chance * PRISON_STUN.dexFactor)}. Não afeta chefes.`,
      `物理ダメージを受けた時、${percent(chance)}の確率で攻撃者を${PRISON_STUN.seconds}秒間スタンさせる。素のDEXが${PRISON_STUN.dex}以上なら${percent(chance * PRISON_STUN.dexFactor)}。ボスには無効。`
    ))(PRISON_STUN.chance),
  ]);
  define(4222, "skel_prisoner", "armor", [
    extra("counterSleepChance", chance => text(
      `${percent(chance)} de probabilidad al recibir un golpe físico de dormir al atacante ${PRISON_SLEEP.seconds} s. Cualquier daño lo despierta. No afecta a jefes.`,
      `${percent(chance)} chance when physically hit to put the attacker to sleep for ${PRISON_SLEEP.seconds} s. Any damage wakes it. Bosses are immune.`,
      `受到物理傷害時，有 ${percent(chance)} 機率讓攻擊者睡眠 ${PRISON_SLEEP.seconds} 秒，受到傷害就會醒來。對頭目無效。`,
      `${percent(chance)} de chance ao receber um golpe físico de adormecer o atacante por ${PRISON_SLEEP.seconds} s. Qualquer dano o desperta. Não afeta chefes.`,
      `物理ダメージを受けた時、${percent(chance)}の確率で攻撃者を${PRISON_SLEEP.seconds}秒間睡眠させる。ダメージを受けると目覚める。ボスには無効。`
    ))(PRISON_SLEEP.chance),
  ]);
  define(4275, "zombie_prisoner", "shoes", [
    extra("undeadExp", amount => text(
      `EXP de monstruos no muertos +${percent(amount)}`, `EXP from Undead monsters +${percent(amount)}`,
      `打倒不死系魔物獲得的經驗值 +${percent(amount)}`, `EXP de monstros Mortos-Vivos +${percent(amount)}`,
      `不死形モンスターから得る経験値 +${percent(amount)}`
    ))(.10),
  ]);
  define(4329, "phendark", "weapon", [
    extra("humanDrain", amount => text(
      `Los ataques físicos cuerpo a cuerpo absorben como HP el ${percent(amount)} del daño a monstruos semihumanos y jugadores. Comparte el límite de robo de vida.`,
      `Melee physical attacks absorb ${percent(amount)} of damage dealt to Demi-Human monsters and players as HP. Shares the lifesteal cap.`,
      `近戰物理攻擊人類系魔物或玩家時，吸血 ${percent(amount)}，與其他吸血共用上限。`,
      `Ataques físicos corpo a corpo absorvem como HP ${percent(amount)} do dano a monstros Humanoides e jogadores. Compartilha o limite de roubo de vida.`,
      `近接物理攻撃で人間形モンスターやプレイヤーに与えたダメージの${percent(amount)}をHPとして吸収。吸血の上限を共有。`
    ))(.01),
  ]);
}

export function prisonCardDamage(ext, hit) {
  return ext.performerDamage && !hit.final && performerAttacks.has(hit.src) ? 1 + ext.performerDamage : 1;
}

export function prisonCardHit(game, enemy, damage, hit, { tags, race, random, sonicBlow }) {
  if (damage <= 0 || game.guildWar || !tags?.includes("physical")) return;
  const { sonicBlowChance, humanDrain } = game.stats.ext;
  // Players are Demi-Human too. Guild wars resolve the same drain on the battle server.
  if (humanDrain && (race === "demihuman" || game.pvp?.duel) && game.hp > 0 && tags.includes("melee")) game.stealLife(damage * humanDrain);
  if (!sonicBlowChance || hit.part || hit.final || enemy.hp <= 0 || game.sonicBlowReadyAt > game.time ||
      random() >= sonicBlowChance) return;
  game.sonicBlowReadyAt = game.time + SONIC_BLOW_ON_HIT.cooldown;
  game.schedule(.05, () => {
    if (enemy.dead || enemy.removed || game.player.dead) return;
    game.sonicBlowCard ??= sonicBlow();
    game.sonicBlowCard.fire(game, { kind: "enemy", e: enemy, all: [enemy], only: true });
  });
}

// Run after reflected damage, which would wake the attacker at once.
export function prisonCardCounter(game, attacker, random) {
  if (game.guildWar || game.pvp || game.hp <= 0 || !attacker?.def || attacker.def.boss ||
      attacker.trap || attacker.dead || attacker.removed) return;
  const { counterStunChance = 0, counterSleepChance = 0 } = game.stats.ext;
  if (counterStunChance && random() < counterStunChance)
    attacker.stunUntil = Math.max(attacker.stunUntil, game.time + PRISON_STUN.seconds);
  if (counterSleepChance && random() < counterSleepChance)
    attacker.sleepUntil = Math.max(attacker.sleepUntil, game.time + PRISON_SLEEP.seconds);
}

// Preserve clears and achievements for characters and saves made before
// the hall MVP changed. Normalize on read without changing the original save.
const oldMvp = "abyss_commander";
const hallMvp = id => id === oldMvp ? "dark_illusion" : id;
export function hallClearIds(ids) {
  return ids?.includes(oldMvp) ? [...new Set(ids.map(hallMvp))] : ids;
}

export function hallChronicle(record) {
  if (!record?.kills?.[oldMvp]) return record;
  const kills = { ...record.kills };
  kills.dark_illusion = (kills.dark_illusion ?? 0) + kills[oldMvp];
  delete kills[oldMvp];
  const seen = (record.seen ?? []).map(id => id.replace(/^mvp_abyss_commander_/, "mvp_dark_illusion_"));
  return { ...record, kills, seen: [...new Set(seen)] };
}

export function resumeKnightsHall(save) {
  return {
    ...save,
    bosses: save.bosses.map(boss => boss.id === oldMvp ? { ...boss, id: hallMvp(boss.id) } : boss),
    mvpsKilled: hallClearIds(save.mvpsKilled),
    killsBy: save.killsBy?.map(([id, count]) => [hallMvp(id), count]),
  };
}

// Lock on once. Three rows of spectral lances run along the aisle, five
// cells apart. The challenge variant adds a simultaneous transverse rank.
export function lanceFormation({ x, y }, cross) {
  const lanes = [];
  for (const offset of [-160, 0, 160]) {
    lanes.push({ kind: "line", x: x + offset, y: y - 480, ang: Math.PI / 2, len: 960, w: 72, overlay: true, purple: cross });
    if (cross) lanes.push({ kind: "line", x: x - 480, y: y + offset, ang: 0, len: 960, w: 72, overlay: true, purple: true });
  }
  return lanes;
}

// Zealotus's whip sweeps the 45 degrees ahead, clockwise or counterclockwise.
export const WHIP = Object.freeze({ reach: 300, half: Math.PI / 8, warning: 1100, sweep: 350, damage: 15 });
export function whipSwing(center, rnd) {
  const turn = rnd() < .5 ? -1 : 1;
  return { center, turn, at: step => center + turn * WHIP.half * (2 * step - 1) };
}

// Each chain takes its own eighth of the circle at random, so there is always
// a gap to stand in. Stepping by three keeps consecutive chains apart.
export const CHAINS = Object.freeze({ count: 8, reach: 620, width: 26, warning: 1250, interval: .08, damage: 10 });
export function chainAngles(rnd) {
  const slot = Math.PI * 2 / CHAINS.count, turn = rnd() * Math.PI * 2;
  return Array.from({ length: CHAINS.count }, (_, i) => turn + (i * 3 % CHAINS.count + rnd() * .6) * slot);
}

export function darkWaveAngles(center) {
  return [[0, -.6, .6], [-.3, .3]].map(fan => fan.map(offset => center + offset));
}

const names = {
  [KNIGHTS_NAME]: ["Glast Heim Chivalry 1F", "古城騎士團 1 樓", "Cavalaria de Glast Heim 1F", "グラストヘイム騎士団 1F"],
  "Salón sur": ["South Hall", "南側大廳", "Salão Sul", "南の大広間"],
  [KNIGHTS_HINT]: [
    "Sidestep between the lances. Move diagonally when they cross. Leave the circles before the meteors land.",
    "幻影槍陣往側邊閃，十字槍陣斜走。迷幻之王施放隕石術時，快移出警示圈。",
    "Desvie para o espaço entre as lanças ou na diagonal se elas se cruzarem. Saia dos círculos antes da queda dos meteoros.",
    "槍の隙間へ横移動。十字に重なったら斜めに避けよう。隕石が落ちる前に警告円の外へ。",
  ],
  "Hall Rideword": ["Rideword", "飛行魔書", "Rideword", "ライドワード"],
  Raydric: ["Raydric", "幽靈劍士", "Raydric", "レイドリック"],
  "Raydric Archer": ["Raydric Archer", "幽靈弓箭手", "Raydric Arqueiro", "レイドリックアーチャー"],
  Alice: ["Alice", "愛麗絲女僕", "Alice", "アリス"],
  Aliza: ["Aliza", "愛麗莎", "Aliza", "エリザ"],
  "Hall Khalitzburg": ["Khalitzburg", "卡利斯格", "Khalitzburg", "カーリッツバーグ"],
  "Giant Whisper": ["Giant Whisper", "巨大白幽靈", "Sussurro Gigante", "巨大ウィスパー"],
  "Mighty Raydric": ["Mighty Raydric", "雄壯幽靈劍士", "Raydric Poderoso", "剛腕のレイドリック"],
  "Dark Illusion": ["Dark Illusion", "迷幻之王", "Ilusão das Trevas", "ダークイリュージョン"],
  "Alarido espectral": ["Spectral Wail", "幽魂尖嘯", "Grito Espectral", "亡霊の叫び"],
  "Fuegos fatuos": ["Will-o’-the-Wisps", "遊魂鬼火", "Fogos-fátuos", "鬼火"],
  "Carga de la guardia": ["Guard Charge", "禁衛突進", "Investida da Guarda", "衛兵突撃"],
  "Tajo de la guardia": ["Guard Slash", "禁衛橫斬", "Corte da Guarda", "衛兵の薙ぎ払い"],
  "Carga ilusoria": ["Illusion Charge", "幻影突擊", "Investida Ilusória", "幻影突撃"],
  "Lanzas ilusorias": ["Illusion Lances", "幻影槍陣", "Lanças Ilusórias", "幻影の槍陣"],
  "Lanzas cruzadas": ["Crossed Lances", "十字槍陣", "Lanças Cruzadas", "十字槍陣"],
  [PRISON_NAME]: ["Glast Heim Underprison 2F", "古城監獄 2 樓", "Prisão Subterrânea de Glast Heim 2F", "グラストヘイム地下監獄 2F"],
  "Bloque de celdas": ["Cell Block", "牢房區", "Bloco de Celas", "監房区画"],
  [PRISON_HINT]: [
    "Leave the wedge before Zealotus's whip crosses it, and stand between the chains thrown around the boss.",
    "艾斯恩魔女揮鞭前先離開扇形警示區；施放鎖鏈之舞時，站到鎖鏈之間的空隙。",
    "Saia do cone antes da chicotada de Zealotus e fique entre as correntes lançadas ao redor.",
    "ジェルツシュの鞭が届く前に扇形の警告から出て、鎖の舞では鎖と鎖の間に立とう。",
  ],
  "Skeleton Prisoner": ["Skeleton Prisoner", "邪骸戰俘", "Prisioneiro Esqueleto", "スケルプリズナー"],
  "Zombie Prisoner": ["Zombie Prisoner", "腐屍戰俘", "Prisioneiro Zumbi", "ゾンビプリズナー"],
  "Prison Cramp": ["Cramp", "藍鼠", "Cãibra", "クランプ"],
  "Prison Hunter Fly": ["Hunter Fly", "赤蒼蠅", "Mosca Caçadora", "ハンターフライ"],
  Injustice: ["Injustice", "邪惡使者", "Injustiça", "インジャスティス"],
  Rybio: ["Rybio", "瑞比歐", "Rybio", "リビオ"],
  Phendark: ["Phendark", "阿修羅狂戰士", "Phendark", "ペンダリ"],
  Zealotus: ["Zealotus", "艾斯恩魔女", "Zealotus", "ジェルツシュ"],
  "Latigazo": ["Whip Lash", "鞭擊", "Chicotada", "鞭打ち"],
  "Danza de cadenas": ["Chain Dance", "鎖鏈之舞", "Dança das Correntes", "鎖の舞"],
  "Salto instantáneo": ["Teleport", "瞬移", "Teleporte", "テレポート"],
  "Golpe sónico": ["Sonic Blow", "音速投擲", "Lâminas Destruidoras", "ソニックブロー"],
  "Rugido de Rybio": ["Rybio Roar", "瑞比歐怒吼", "Rugido de Rybio", "リビオの咆哮"],
  "Pisotón infernal": ["Infernal Stomp", "地獄踐踏", "Pisão Infernal", "地獄の踏みつけ"],
  "Marea de oscuridad": ["Dark Wave", "暗黑波動", "Onda Sombria", "闇の波動"],
  "¡A sus celdas!": ["Back to Your Cells!", "回牢房去！", "Para as Celas!", "監房へ戻れ！"],
  "Grilletes": ["Shackles", "鐐銬", "Grilhões", "足枷"],
};
const languages = { en: 0, "zh-TW": 1, "pt-BR": 2, ja: 3 };
export function knightsText(lang, key) {
  return Object.hasOwn(names, key) ? names[key][languages[lang]] : undefined;
}

// Chivalry uses the same stack for both Raydrics, and reuses the original
// Rideword (Clock Tower) and Khalitzburg (Churchyard) entries.
export function linkKnightsDrops(drops) {
  drops.hall_rideword = drops.rideword;
  drops.hall_khalitzburg = drops.khalitzburg;
  drops.mighty_raydric = drops.raydric;
}

export const GIANT_WHISPER = Object.freeze({ threshold: 80, atk: 20, hp: .03, crit: .03 });

const DARK_ILLUSION_SET_HP = .10;

export function registerKnightsCards(define, { neutral, flee, dex, extra, text }) {
  define(4133, "raydric", "garment", [neutral(.20)]);
  define(4187, "raydric_archer", "accessory", [
    dex(2),
    extra("basicAttackSpeed", amount => {
      const percent = Math.round(amount * 100) + "%";
      return text(
        `+${percent} de velocidad de ataque básico`, `+${percent} basic attack speed`,
        `普攻速度 +${percent}`, `+${percent} de velocidade de ataque básico`, `通常攻撃速度 +${percent}`
      );
    })(.05),
  ]);
  define(4253, "alice", "shield", [
    extra("aliceGuard", amount => {
      const percent = Math.round(amount * 100) + "%";
      return text(
        `Daño físico recibido de minijefes y MVP -${percent}, de monstruos normales y élites +${percent}.`,
        `Physical damage taken from minibosses and MVPs -${percent}, from normal and elite monsters +${percent}.`,
        `受到小王與 MVP 的物理傷害 -${percent}，受到一般怪物與菁英怪的物理傷害 +${percent}。`,
        `Dano físico recebido de minichefes e MVPs -${percent}, de monstros normais e de elite +${percent}.`,
        `中ボス・MVPから受ける物理ダメージ-${percent}、一般・エリートからは+${percent}。`
      );
    })(.40),
  ]);
  // As on Orc Baby, RO's FLEE +10 maps to two percentage points here.
  define(4303, "whisper_boss", "garment", [
    flee(.02), extra("giantWhisper", copies => {
      const str = "STR ≥ 80 → ATK +" + GIANT_WHISPER.atk * copies;
      const vit = "VIT ≥ 80 → HP +" + Math.round(GIANT_WHISPER.hp * copies * 100) + "%";
      const luk = "LUK ≥ 80 → CRI +" + Math.round(GIANT_WHISPER.crit * copies * 100) + "%";
      const bonuses = [str, vit, luk].join("\n");
      return text("Atributos base\n", "Base attributes\n", "依基本素質分別判定\n", "Atributos base\n", "基本ステータスで個別判定\n") + bonuses;
    })(1),
  ]);
  define(4169, "dark_illusion", "headgear", [
    extra("darkIllusion", amount => {
      const percent = Math.round(100 * amount) + "%";
      const hp = Math.round(100 * DARK_ILLUSION_SET_HP) + "%";
      return text(
        `Tiempo de lanzamiento -${percent}. Con la carta Dark Lord, PS máx. +${hp}.`,
        `Cast time -${percent}. With Dark Lord Card, Max HP +${hp}.`,
        `詠唱時間 -${percent}。搭配黑暗之王卡片時，最大 HP +${hp}。`,
        `Tempo de conjuração -${percent}. Com a Carta Senhor das Trevas, HP máx. +${hp}.`,
        `詠唱時間-${percent}。ダークロードカードと共に装備時、最大HP+${hp}。`
      );
    })(.20),
  ]);
}

// Read the character’s allocation before equipment, talents and buffs.
export function applyKnightsCardStats(stats, base) {
  const ext = stats.ext, copies = ext.giantWhisper;
  if (ext.counterStunChance && base.dex >= PRISON_STUN.dex) ext.counterStunChance *= PRISON_STUN.dexFactor;
  if (copies) {
    if (base.str >= GIANT_WHISPER.threshold) stats.atk += copies * GIANT_WHISPER.atk;
    if (base.vit >= GIANT_WHISPER.threshold) ext.giantWhisperHp = copies * GIANT_WHISPER.hp;
    if (base.luk >= GIANT_WHISPER.threshold) stats.critChance += copies * GIANT_WHISPER.crit;
  }
}

export function knightsHpFactor(ext) {
  const setHp = ext.darkIllusion && ext.darkLordMeteorChance ? DARK_ILLUSION_SET_HP : 0;
  return 1 + (ext.giantWhisperHp ?? 0) + setHp;
}

export function variableCastFactor(ext) {
  return Math.max(0, 1 - (ext?.darkIllusion ?? 0));
}

// Circle bursts and rain use a shared effect type. Keep weapon strikes,
// charges and arrows physical even when the weapon itself has an element.
const magicBursts = new Set(["blaze", "fire", "dark", "holy", "thunder", "water", "shaman", "sound"]);
export function isMagicBurst(effect) {
  return magicBursts.has(effect);
}

export function aliceHitFactor(guard, boss) {
  return boss ? Math.max(0, 1 - guard) : 1 + guard;
}
