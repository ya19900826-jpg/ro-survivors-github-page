// Abyss Lake Underground Cave, a large expedition one step above the Glast Heim
// Underprison. Its three native floors (abyss_01 to abyss_03) share one map file
// and every resident is a dragon. The run itself is in standalone-abyss-raid.js.
export const ABYSS_ID = "abyss_03";
export const ABYSS_NAME = "Cueva subterránea del Lago del Abismo";
export const ABYSS_RAID_NAME = "大型遠征・深淵湖地下洞穴";
export const ABYSS_HINT = "Rompe los huevos antes de que eclosionen. Apártate del cono de fuego y de la línea oscura de Detardeurus.";

// The floors in the shared map, in whole-map GAT cells: the corner of each one is
// the one in scripts/build-abyss-lake-map.py. Everyone arrives at `start`.
export const ABYSS_FLOORS = Object.freeze([
  { title: "深淵湖地下洞穴 1 樓", name: "Lago del Abismo 1F", x0: 0, y0: 10, size: 300, start: [150, 140] },
  { title: "深淵湖地下洞穴 2 樓", name: "Lago del Abismo 2F", x0: 320, y0: 10, size: 300, start: [385, 265] },
  { title: "深淵湖地下洞穴 3 樓", name: "Lago del Abismo 3F", x0: 640, y0: 60, size: 200, start: [746, 204] },
].map(({ size, ...floor }) => Object.freeze({ ...floor, x1: floor.x0 + size, y1: floor.y0 + size })));

// The ordinary party table grows from x1 to x2.75 monsters, x2.25 mob HP and x4
// boss HP for three players. The same share per head for five is x2.5 monsters,
// x4.1 mob HP and x6.7 boss HP. The easy level is a fifth above that, standard twice
// and hard almost three times as strong. The extra strength goes to HP and hits, so
// the screen never holds more than a trio's horde: every level keeps the same number
// of monsters. "loot" multiplies the drop rates and "rolls" adds chances at boss
// gear, which is all but certain from the standard level up.
export const ABYSS_LEVELS = Object.freeze([
  { name: "簡單", note: "略高於五人強度", count: 2.5, hp: 5, boss: 8, damage: 2, loot: 1 },
  { name: "標準", note: "約五人強度的 2 倍", count: 2.5, hp: 8.2, boss: 13.4, damage: 2.5, loot: 2 },
  { name: "困難", note: "約五人強度的 3 倍", count: 2.5, hp: 11.6, boss: 18.8, damage: 3.2, loot: 3, rolls: 1 },
].map(Object.freeze));
// Floor bosses hit this much harder than the damage of the level.
export const ABYSS_BOSS_HIT = 2;
export const abyssLevel = diff => ABYSS_LEVELS[diff?.raid] ?? ABYSS_LEVELS[1];

export const ABYSS_MONSTERS = [
  { id: "novus", name: "Novus", level: 76, hp: 2750, speed: 156, damage: 38, exp: 20, radius: 14 },
  { id: "novus_yellow", name: "Yellow Novus", level: 76, hp: 2600, speed: 164, damage: 36, exp: 19, radius: 13 },
  { id: "ferus", name: "Red Ferus", level: 77, hp: 5500, speed: 112, damage: 50, exp: 25, radius: 21 },
  { id: "ferus_green", name: "Green Ferus", level: 78, hp: 5800, speed: 106, damage: 51, exp: 26, radius: 21 },
  { id: "acidus_silver", name: "Blue Acidus", level: 79, hp: 3900, speed: 108, damage: 46, exp: 25, radius: 20,
    ranged: { range: 340, cd: 4.2, warn: 1.3, windup: .3, radius: 50, fx: "fx_lightningspear" } },
  // As in RO, an egg left alone hatches. Only a few lie around the hero at once.
  { id: "dragon_egg", name: "Dragon Egg", level: 76, hp: 4600, speed: 0, damage: 0, exp: 14, radius: 15,
    sprout: { min: 200, max: 360, cap: 6 }, hatch: { id: "novus", secs: 8 } },
  { id: "acidus", name: "Gold Acidus", level: 78, hp: 3_200_000, speed: 116, damage: 134, exp: 1650, radius: 62, scale: 3.1, boss: "mini", lootRolls: 2 },
  { id: "hydrolancer", name: "Hydrolancer", level: 79, hp: 3_900_000, speed: 112, damage: 154, exp: 2000, radius: 72, scale: 2.6, boss: "mini", lootRolls: 2 },
  { id: "detale", name: "Detardeurus", level: 80, hp: 7_800_000, speed: 122, damage: 181, exp: 5200, radius: 92, scale: 2.6, boss: "mvp", lootRolls: 4 },
];

export const ABYSS_TRAITS = {
  novus: ["dragon", "neutral", "small"], novus_yellow: ["dragon", "neutral", "small"],
  ferus: ["dragon", "fire", "large"], ferus_green: ["dragon", "earth", "large"],
  acidus_silver: ["dragon", "wind", "large"], dragon_egg: ["dragon", "neutral", "medium"],
  acidus: ["dragon", "holy", "large"], hydrolancer: ["dragon", "shadow", "large"], detale: ["dragon", "shadow", "large"],
};

export const ABYSS_STAGE = {
  // The extracted client has no music, so the cave shares the Geffen Dungeon theme.
  map: "abyss_lake", bgm: "geffen_dungeon", runLength: 720, mvpTime: 300, jobCap: 100, jobExp: 4, mobExp: 3.65,
  syncWaveStats: true,
  start: ABYSS_FLOORS[0].start,
  raidLevels: ABYSS_LEVELS,
  areas: ABYSS_FLOORS.map(({ name, x0, y0, x1, y1 }) => ({ name, x0, y0, x1, y1 })),
  // Three minutes of monsters per floor, then its boss.
  waves: [
    { from: 0, to: 90, pool: ["novus", "novus_yellow", "ferus"], perSecond: 1.5, maxAlive: 66 },
    { from: 90, to: 180, pool: ["ferus", "novus", "novus_yellow", "dragon_egg"], perSecond: 2.2, maxAlive: 104 },
    { from: 180, to: 360, pool: ["ferus", "ferus_green", "novus_yellow", "acidus_silver", "dragon_egg"], perSecond: 3, maxAlive: 150 },
    { from: 360, to: 450, pool: ["ferus_green", "acidus_silver", "ferus", "novus_yellow", "dragon_egg"], perSecond: 3.9, maxAlive: 205 },
    { from: 450, to: 720, pool: ["ferus", "ferus_green", "acidus_silver", "novus", "ferus_green", "dragon_egg"], perSecond: 4.5, maxAlive: 230 },
  ],
  bosses: [{ t: 180, id: "acidus" }, { t: 360, id: "hydrolancer" }, { t: 540, id: "detale" }],
  bossDmg: { acidus: ABYSS_BOSS_HIT, hydrolancer: ABYSS_BOSS_HIT, detale: ABYSS_BOSS_HIT },
  mobCurve: { like: "payon_cave", mult: 1.3 * 1.15 * 1.1 * 1.12 ** 10, hpMult: 1.4641 },
  ramp: { hp: .104, damage: .3, gems: .25, full: 450, early: { hp: .24, until: 60 } },
  climb: 2.059, hpClimb: 2.091, mobHp: .791, mobAtk: .857, mobDmg: .75, gemExp: 1.38,
};

// Upper headgear no other tier 4 stage drops, dragon garments, a two-slot rifle
// and a fire sword. A tier 4 piece can also roll second job skills.
export const ABYSS_GEAR = {
  novus: [{ id: 2285, rate: 15 }, { id: 5012, rate: 15 }],
  novus_yellow: [{ id: 2251, rate: 15 }, { id: 5046, rate: 15 }],
  ferus: [{ id: 2299, rate: 15 }, { id: 2526, rate: 15 }],
  ferus_green: [{ id: 2254, rate: 15 }, { id: 2527, rate: 15 }],
  acidus_silver: [{ id: 13152, rate: 30 }, { id: 2256, rate: 15 }],
  dragon_egg: [{ id: 2282, rate: 10 }],
  acidus: [{ id: 13152, rate: 200 }, { id: 2256, rate: 150 }, { id: 2527, rate: 100 }],
  hydrolancer: [{ id: 2526, rate: 200 }, { id: 5019, rate: 150 }, { id: 2299, rate: 100 }],
  detale: [{ id: 13420, rate: 250 }, { id: 18893, rate: 200 }, { id: 5019, rate: 150 }, { id: 2527, rate: 100 }],
};

// Fire Breath fills the wedge ahead, Dark Breath runs along one lane until the
// first wall, and Dragon Fear throws everyone nearby away from the boss.
export const FIRE_BREATH = Object.freeze({ reach: 560, half: .5, warning: 1500, damage: 10 });
export const DARK_BREATH = Object.freeze({ reach: 920, width: 190, warning: 1650, damage: 15 });
export const DRAGON_FEAR = Object.freeze({ radius: 360, warning: 1500, damage: 2, push: 240, pushMs: 320, slow: .35, slowSecs: 2 });

// Hydrolancer's heads breathe side by side: the middle one at the target.
export const HEADS = Object.freeze({ spread: .5, reach: 820, width: 120, warning: 1500, damage: 2.2 });
export const headAngles = center => [center, center - HEADS.spread, center + HEADS.spread];

// How far along the push the hero is after `ms`, slowing down towards the end.
export function pushProgress(ms) {
  const t = Math.max(0, Math.min(1, ms / DRAGON_FEAR.pushMs));
  return 1 - (1 - t) * (1 - t);
}

// Cards. Fire Pillar and Meteor Storm are the two fire spells of the RO card.
export const NOVUS_BLIND = Object.freeze({ chance: .05, seconds: 3 });
export const DETALE_WARD = Object.freeze({ chance: .05, seconds: 2 });
const wizardFire = new Set(["fire_pillar", "meteor_storm"]);

export function registerAbyssCards(define, { hp, hpPct, regen, vit, haste, extra, text }) {
  const percent = amount => Math.round(amount * 100) + "%";
  define(4386, "detale", "armor", [
    extra("magicResist", amount => text(
      `Daño mágico recibido -${percent(amount)}`, `Magic damage taken -${percent(amount)}`,
      `受到的魔法傷害 -${percent(amount)}`, `Dano mágico recebido -${percent(amount)}`, `受ける魔法ダメージ -${percent(amount)}`
    ))(.10),
    extra("magicWardChance", chance => text(
      `${percent(chance)} de probabilidad al recibir daño mágico de ser inmune a la magia durante ${DETALE_WARD.seconds} s, incluido ese golpe.`,
      `${percent(chance)} chance when hit by magic to become immune to magic damage for ${DETALE_WARD.seconds} s, including that hit.`,
      `受到魔法傷害時，有 ${percent(chance)} 機率在 ${DETALE_WARD.seconds} 秒內免疫魔法傷害，包含該次傷害。`,
      `${percent(chance)} de chance ao receber dano mágico de ficar imune a dano mágico por ${DETALE_WARD.seconds} s, incluindo esse golpe.`,
      `魔法ダメージを受けた時、${percent(chance)}の確率でその攻撃を含め${DETALE_WARD.seconds}秒間魔法ダメージを無効化。`
    ))(DETALE_WARD.chance),
  ]);
  define(4384, "hydrolancer", "accessory", [
    extra("spellBreakChance", chance => text(
      `${percent(chance)} de probabilidad de anular un golpe mágico.`,
      `${percent(chance)} chance to cancel a magic hit.`,
      `受到魔法傷害時，有 ${percent(chance)} 機率抵銷該次傷害。`,
      `${percent(chance)} de chance de anular um golpe mágico.`,
      `魔法ダメージを受けた時、${percent(chance)}の確率でそのダメージを無効化。`
    ))(.08),
  ]);
  define(4378, "acidus", "shoes", [hpPct(.08)]);
  define(4379, "acidus_silver", "headgear", [haste(.03)]);
  define(4380, "ferus", "weapon", [
    extra("wizardFireDamage", amount => text(
      `Daño de Fire Pillar y Meteor Storm +${percent(amount)}`, `Fire Pillar and Meteor Storm damage +${percent(amount)}`,
      `火柱攻擊和隕石術的傷害 +${percent(amount)}`, `Dano de Coluna de Fogo e Chuva de Meteoros +${percent(amount)}`,
      `ファイアーピラーとメテオストームのダメージ +${percent(amount)}`
    ))(.08),
  ]);
  define(4381, "ferus_green", "shoes", [vit(1), hpPct(.05)]);
  define(4382, "novus_yellow", "armor", [hp(60), regen(1)]);
  define(4383, "novus", "armor", [
    extra("counterBlindChance", chance => text(
      `${percent(chance)} de probabilidad al recibir un golpe físico de cegar al atacante ${NOVUS_BLIND.seconds} s: deambula sin atacar. No afecta a jefes ni jugadores.`,
      `${percent(chance)} chance when physically hit to blind the attacker for ${NOVUS_BLIND.seconds} s, so it wanders without attacking. Bosses and players are immune.`,
      `受到物理傷害時，有 ${percent(chance)} 機率致盲攻擊者 ${NOVUS_BLIND.seconds} 秒，使其四處遊蕩、不攻擊。對頭目和玩家無效。`,
      `${percent(chance)} de chance ao receber um golpe físico de cegar o atacante por ${NOVUS_BLIND.seconds} s: ele vagueia sem atacar. Não afeta chefes nem jogadores.`,
      `物理ダメージを受けた時、${percent(chance)}の確率で攻撃者を${NOVUS_BLIND.seconds}秒間暗闇にし、攻撃せずさまよわせる。ボスとプレイヤーには無効。`
    ))(NOVUS_BLIND.chance),
  ]);
  define(4385, "dragon_egg", "accessory", [
    extra("dragonExp", amount => text(
      `EXP de monstruos dragón +${percent(amount)}`, `EXP from Dragon monsters +${percent(amount)}`,
      `打倒龍族魔物獲得的經驗值 +${percent(amount)}`, `EXP de monstros Dragão +${percent(amount)}`,
      `竜族モンスターから得る経験値 +${percent(amount)}`
    ))(.10),
  ]);
}

export const wizardFireFactor = (stats, skill) =>
  stats.wizardFireDamage && wizardFire.has(skill) ? 1 + stats.wizardFireDamage : 1;
export const abyssCardDamage = (ext, hit) => hit.final ? 1 : wizardFireFactor(ext, hit.src);

// True when a magic hit does nothing. Detardeurus's ward outlasts the hit that
// raised it; Hydrolancer only breaks that one spell. The battle service applies
// the same rule to duels and guild wars, where `target` is a seat and `second`
// is 1000 because its clock runs in milliseconds.
export function magicWarded(target, stats, now, random, second = 1) {
  if (target.magicWardUntil > now) return true;
  const { magicWardChance = 0, spellBreakChance = 0 } = stats;
  if (magicWardChance > 0 && random() < magicWardChance) {
    target.magicWardUntil = now + DETALE_WARD.seconds * second;
    return true;
  }
  return spellBreakChance > 0 && random() < spellBreakChance;
}
export const abyssMagicWard = (game, random) => magicWarded(game, game.stats.ext, game.time, random);

export function abyssCardCounter(game, attacker, random) {
  const { counterBlindChance = 0 } = game.stats.ext;
  if (!counterBlindChance || game.guildWar || game.pvp || game.hp <= 0 || !attacker?.def || attacker.def.boss ||
      attacker.trap || attacker.dead || attacker.removed || random() >= counterBlindChance) return;
  game.applyStatus(attacker, { blind: NOVUS_BLIND.seconds });
}

const names = {
  [ABYSS_NAME]: ["Abyss Lake Underground Cave", "深淵湖地下洞穴", "Caverna Subterrânea do Lago do Abismo", "アビスレイク地下洞窟"],
  ...Object.fromEntries(ABYSS_FLOORS.map(({ name, title }, i) => [name, [`Abyss Lake F${i + 1}`, title, `Lago do Abismo ${i + 1}F`, `アビスレイク ${i + 1}F`]])),
  "Tesoro del dragón": ["Dragon Hoard", "巨龍寶藏", "Tesouro do Dragão", "竜の財宝"],
  [ABYSS_HINT]: [
    "Break the eggs before they hatch. Step out of Detardeurus's fire wedge and dark lane.",
    "龍蛋孵化前先打破。迪塔勒泰晤勒斯吐息前，離開扇形火焰和直線暗黑警示區。",
    "Quebre os ovos antes que choquem. Saia do cone de fogo e da faixa sombria de Detardeurus.",
    "ドラゴンの卵は孵化する前に壊そう。デタルデウルスの扇形の炎と直線の闇のブレスから離れよう。",
  ],
  Novus: ["Novus", "諾博斯", "Novus", "ノヴァス"],
  "Yellow Novus": ["Yellow Novus", "黃諾博斯", "Novus Amarelo", "黄ノヴァス"],
  "Red Ferus": ["Red Ferus", "紅貝勒斯", "Ferus Vermelho", "赤フェルス"],
  "Green Ferus": ["Green Ferus", "綠貝勒斯", "Ferus Verde", "緑フェルス"],
  "Blue Acidus": ["Blue Acidus", "灰俄希托斯", "Acidus Azul", "青アシダス"],
  "Dragon Egg": ["Dragon Egg", "龍蛋", "Ovo de Dragão", "ドラゴンの卵"],
  "Gold Acidus": ["Gold Acidus", "俄希托斯", "Acidus Dourado", "金アシダス"],
  Hydrolancer: ["Hydrolancer", "三頭龍", "Hidrolancer", "ヒドロランサー"],
  Detardeurus: ["Detardeurus", "迪塔勒泰晤勒斯", "Detardeurus", "デタルデウルス"],
  "Bolas de fuego": ["Fireballs", "火球", "Bolas de Fogo", "ファイアーボール"],
  "Pilares de fuego": ["Fire Pillars", "火柱", "Pilares de Fogo", "ファイアーピラー"],
  "Alas sagradas": ["Holy Wings", "神聖之翼", "Asas Sagradas", "聖なる翼"],
  "Tres alientos": ["Triple Breath", "三首吐息", "Sopro Triplo", "三つ首のブレス"],
  "Dentellada triple": ["Triple Bite", "三連咬擊", "Mordida Tripla", "三連噛み"],
  "Niebla del abismo": ["Abyssal Mist", "深淵濃霧", "Névoa do Abismo", "深淵の霧"],
  "Aliento ardiente": ["Fire Breath", "火焰吐息", "Sopro de Fogo", "ファイアーブレス"],
  "Aliento oscuro": ["Dark Breath", "暗黑吐息", "Sopro das Trevas", "ダークブレス"],
  "Terror del dragón": ["Dragon Fear", "龍之恐懼", "Terror do Dragão", "ドラゴンフィアー"],
  "Nidada de dragón": ["Dragon Clutch", "召喚龍蛋", "Ninhada de Dragão", "ドラゴンの産卵"],
};
const languages = { en: 0, "zh-TW": 1, "pt-BR": 2, ja: 3 };
export function abyssText(lang, key) {
  return Object.hasOwn(names, key) ? names[key][languages[lang]] : undefined;
}
