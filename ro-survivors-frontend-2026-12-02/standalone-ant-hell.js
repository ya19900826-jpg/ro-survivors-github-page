// Ant Hell (anthell02). New hunts use the shared world boss. The local stage
// remains available to the save loader for runs started before this change.
// Design: docs/world-boss-design.md.

import { BOSS_MODES, WORLD_BOSS_RUN_SECS, MAYA_WORLD_LOOT, mayaWorldGear } from "./standalone-world-boss-protocol.js";

export { MAYA_WORLD_LOOT, mayaWorldGear };

export const ANT_NEST_STAGE = "ant_nest";

// The enraged queen of the last phase uses the client's darker Illusion Maya
// (ill_maya). Naming it in Maya's definition also makes the stage preload it.
export const MAYA_ENRAGED_SPRITE = "maya_enraged";

// Only old local saves use the ordinary pet roll. World hunts have a separate
// participation reward after both the shared pool and the local queen fall.
export const MAYA_PET = Object.freeze({
  // Maya's 165 px frames at 60% match the 99 px Evil Snake Lord companion.
  scale: .60,
  extraGap: 32, // Keep her abdomen clear of the player while standing beside them.
  canDrop(game, queen) {
    return game.localStageLoot && game.stageId === ANT_NEST_STAGE && !game.coop
      && !queen.wbInit && game.difficulty?.world !== 1 && queen.def.boss === "mvp";
  },
  hint(text) {
    return text(
      "Nido de hormigas · Premio de participación en la caza",
      "Ant Hell · Hunt participation reward",
      "螞蟻地獄 · 蟻后討伐參與獎",
      "Formigueiro Infernal · Prêmio de participação",
      "蟻地獄 · マヤー討伐参加報酬"
    );
  },
  lines(text) {
    return {
      start: [text("¡Sígueme y no pises los huevos!", "Follow me. Mind the eggs!", "跟緊本后，別踩到蛋！", "Siga-me. Cuidado com os ovos!", "ついておいで。卵を踏まぬように！")],
      hurt: [text("¡Detrás de mí, rápido!", "Quick, behind me!", "快躲到本后身後！", "Depressa, fique atrás de mim!", "早くわらわの後ろへ！")],
      streak: [text("¡Te nombro capitán de mi guardia!", "I name you captain of my guard!", "本后封你為兵蟻隊長！", "Você vai comandar minha guarda!", "そなたを兵隊アリの隊長に任ずる！")],
      death: [text("Volvamos al nido. Mañana lucharemos.", "Back to the nest. We fight tomorrow.", "回巢吧，明天再戰。", "De volta ao ninho. Amanhã lutaremos.", "巣に戻ろう。明日また戦うのじゃ。")],
    };
  },
});

// Ant Hell residents, a Lv 44–50 band between Orc Village and Labyrinth Forest.
// Monster strength still comes from the stage's own scaling.
export const ANT_HELL_MONSTERS = Object.freeze([
  { id: "andre", name: "Andre", level: 44, hp: 5000, speed: 95, damage: 42, exp: 24, radius: 15 },
  { id: "piere", name: "Piere", level: 45, hp: 5100, speed: 105, damage: 42, exp: 25, radius: 15 },
  { id: "deniro", name: "Deniro", level: 45, hp: 5300, speed: 95, damage: 44, exp: 25, radius: 15 },
  { id: "vitata", name: "Vitata", level: 46, hp: 4700, speed: 80, damage: 38, exp: 26, radius: 16 },
  { id: "giearth", name: "Giearth", level: 47, hp: 5900, speed: 90, damage: 46, exp: 27, radius: 16 },
  { id: "soldier_andre", name: "Soldier Andre", level: 48, hp: 6800, speed: 100, damage: 48, exp: 29, radius: 17 },
  // Eggs never move or bite: break them before they hatch.
  { id: "ant_egg", name: "Ant Egg", level: 44, hp: 2600, speed: 0, damage: 0, exp: 6, radius: 15 },
  // The queen is drawn at twice a usual MVP's size (they show about 130–175 px
  // tall at scale 1.5; her own sprite is already 166 px), with a body to match.
  { id: "maya", name: "Maya", level: 50, hp: 26e5, speed: 100, damage: 120, exp: 3400, radius: 72, scale: 2, boss: "mvp",
    phaseSprite: MAYA_ENRAGED_SPRITE, summons: Object.freeze(["ant_egg", "soldier_andre"]) },
].map(Object.freeze));

// Race, element and size, as in the original client: every ant is an insect.
export const ANT_HELL_TRAITS = Object.freeze({
  andre: ["insect", "earth", "small"], piere: ["insect", "earth", "small"], deniro: ["insect", "earth", "small"],
  vitata: ["insect", "earth", "small"], giearth: ["demon", "earth", "small"], soldier_andre: ["insect", "earth", "medium"],
  ant_egg: ["formless", "neutral", "small"], maya: ["insect", "earth", "large"],
});

// Kills count at these levels for Base EXP, like the other native stages.
export const ANT_HELL_MOB_LEVELS = Object.freeze({
  andre: 44, piere: 45, deniro: 45, vitata: 46, giearth: 47, soldier_andre: 48, ant_egg: 44,
});

// The old local stage retains its original spawn schedule for suspended runs.
export const ANT_HELL_WAVES = Object.freeze([
  { from: 0, to: 60, pool: ["andre", "piere", "deniro"], perSecond: 1.4, maxAlive: 60 },
  { from: 60, to: 120, pool: ["andre", "piere", "deniro", "vitata", "giearth"], perSecond: 2.4, maxAlive: 110 },
  { from: 120, to: 300, pool: ["andre", "deniro", "giearth", "soldier_andre"], perSecond: 1.6, maxAlive: 80 },
  { from: 300, to: 600, pool: ["soldier_andre", "giearth", "vitata", "piere"], perSecond: 2.2, maxAlive: 110 },
].map(wave => Object.freeze({ ...wave, pool: Object.freeze(wave.pool) })));

// Scaling follows Orc Village's tier-3 curve one step up; the queen sits between
// Orc Hero and Baphomet in HP. The native map keeps its own lighting, and the run
// starts in the widest chamber (collision cells; the map centre is a cliff edge).
// A plain object like the game's other stage scripts, which runtime code may extend.
export const ANT_NEST_SCRIPT = {
  map: "anthell02", bgm: "ant_hell", start: [234, 241], waves: ANT_HELL_WAVES, mobLevels: ANT_HELL_MOB_LEVELS,
  runLength: 600, mobExp: 1.5, jobCap: 46, jobExp: 3.5,
  bosses: [{ t: 120, id: "maya" }],
  ramp: { hp: .104, damage: .3, gems: .25, full: 450, early: { hp: .24, until: 60 } },
  climb: 2.059, hpClimb: 2.091, mobHp: .791, mobAtk: .857, mobDmg: .75,
  mobCurve: { like: "payon_cave", mult: 1.3 * 1.15 * 1.1 * 1.12 * 1.12 * 1.12 },
  bossHp: { maya: Math.round(32e5 / .95) }, gemExp: 1.3,
};

// Start in the central chamber with Maya already on the first spawn tick.
// The guards and elites keep spawning throughout the hunt.
export const ANT_NEST_WORLD_WAVES = Object.freeze([
  { from: 0, to: 1e9, pool: ["andre", "deniro", "giearth", "vitata", "soldier_andre"], perSecond: 2.5, maxAlive: 60 },
].map(wave => Object.freeze({ ...wave, pool: Object.freeze(wave.pool) })));
export const ANT_NEST_WORLD_LAYOUT = Object.freeze({
  runLength: WORLD_BOSS_RUN_SECS,
  start: Object.freeze([150, 136]), mvpAt: Object.freeze([162, 135]), bosses: Object.freeze([{ t: 0, id: "maya" }]),
  waves: ANT_NEST_WORLD_WAVES, mobHp: .35, fullStart: true, keepWaves: true, eliteEvery: 15, worldRun: true,
});

// Every burrow drops a chest for the run, and one item from this
// table, by weight, with WORLD_BOSS_BURROW_LOOT_CHANCE. There is no sure drop.
// Tiara and Safety Ring are the queen's original drops (no monster dropped either
// before); Crown comes from other royal MVPs. Tiara keeps its fixed bonuses; Crown
// (★ INT and Haste) and Safety Ring (★ Armor and damage taken) grow with the tier.
// Participation and rank prizes also use this table. The card is last-hit only.
export const WORLD_BOSS_BURROW_LOOT_CHANCE = BOSS_MODES.dungeon.rewards.burrowLoot;
// Her world loot is top-tier gear whatever stage tier the nest has (it is not on
// the stage list, so it would count as tier 1, item level 10): tier 4 at the level
// of the T4 stage (Geffen Dungeon, Lv 56–60). Burrow and participation gear use the
// usual tier 3+ MVP roll. Contribution and last-hit gear are always Relic.
export const MAYA_WORLD_LOOT_TIER = 4;
export const MAYA_WORLD_LOOT_LEVEL = 60;
export const MAYA_RELIC_QUALITY = 5;

// The item one burrow drops, or null.
export function mayaBurrowItem(chance = WORLD_BOSS_BURROW_LOOT_CHANCE, random = Math.random) {
  if (!(random() < chance)) return null;
  return mayaWorldGear(random);
}

// The queen's phases, by the share of HP she has left. In the world boss they
// will follow the server-wide pool; in practice they follow her own HP.
export const MAYA_PHASES = Object.freeze({ eggs: .66, enraged: .33 });
export const MAYA_ENRAGE = Object.freeze({ damage: 1.3, speed: 1.3, haste: .7 });
// Eggs hatch into Soldier Andre unless they are broken in time.
// The ring starts outside her (doubled) body.
export const MAYA_EGGS = Object.freeze({ count: 4, opening: 6, hatchSecs: 8, hatchInto: "soldier_andre", spread: [150, 270] });

export function mayaPhase(hp, maxHp) {
  const share = maxHp > 0 ? hp / maxHp : 0;
  return share <= MAYA_PHASES.enraged ? 3 : share <= MAYA_PHASES.eggs ? 2 : 1;
}

// Where the queen lays her eggs: a broken ring around her, so they surround the
// fight without landing on top of her.
export function mayaEggSpots(x, y, count, random) {
  const [near, far] = MAYA_EGGS.spread;
  return Array.from({ length: count }, (_, index) => {
    const angle = (index / count) * Math.PI * 2 + random() * .6;
    const distance = near + random() * (far - near);
    return { x: x + Math.cos(angle) * distance, y: y + Math.sin(angle) * distance };
  });
}

// Text for the stage, its monsters and the queen's skills. The game's keys are
// its Spanish source strings.
export const ANT_HELL_TEXT = Object.freeze({
  "zh-TW": Object.freeze({
    "Nido de hormigas": "螞蟻地獄",
    Maya: "蟻后", Andre: "工蟻", Piere: "皮爾", Deniro: "迪尼羅", Vitata: "維塔塔", Giearth: "吉爾斯",
    "Soldier Andre": "兵蟻", "Ant Egg": "蟻卵",
    "Mandíbulas de la reina": "女王之顎", "Temblor del hormiguero": "天地震動", "Asalto subterráneo": "地底突襲",
    "¡Soldados, a mí!": "兵蟻，到我身邊！", "Puesta de huevos": "產卵", "Carga de la reina": "女王衝鋒",
    "Época de puesta": "產卵期", "Furia de la reina": "狂怒女王",
  }),
  en: Object.freeze({
    "Nido de hormigas": "Ant Hell",
    "Soldier Andre": "Soldier Andre", "Ant Egg": "Ant Egg",
    "Mandíbulas de la reina": "Queen's Jaws", "Temblor del hormiguero": "Nest Tremor", "Asalto subterráneo": "Underground Assault",
    "¡Soldados, a mí!": "Soldiers, to me!", "Puesta de huevos": "Egg Laying", "Carga de la reina": "Queen's Charge",
    "Época de puesta": "Laying Season", "Furia de la reina": "Queen's Fury",
  }),
  "pt-BR": Object.freeze({
    "Nido de hormigas": "Formigueiro Infernal",
    "Soldier Andre": "Andre Soldado", "Ant Egg": "Ovo de Formiga",
    "Mandíbulas de la reina": "Mandíbulas da Rainha", "Temblor del hormiguero": "Tremor do Formigueiro", "Asalto subterráneo": "Ataque Subterrâneo",
    "¡Soldados, a mí!": "Soldados, comigo!", "Puesta de huevos": "Postura de Ovos", "Carga de la reina": "Investida da Rainha",
    "Época de puesta": "Época de Postura", "Furia de la reina": "Fúria da Rainha",
  }),
  ja: Object.freeze({
    "Nido de hormigas": "蟻地獄",
    Maya: "マヤー", Andre: "アンドレ", Piere: "ピエール", Deniro: "デニーロ", Vitata: "ヴィタタ", Giearth: "ギアース",
    "Soldier Andre": "ソルジャーアンドレ", "Ant Egg": "蟻の卵",
    "Mandíbulas de la reina": "女王の顎", "Temblor del hormiguero": "巣の震動", "Asalto subterráneo": "地中強襲",
    "¡Soldados, a mí!": "兵隊よ、来い!", "Puesta de huevos": "産卵", "Carga de la reina": "女王の突撃",
    "Época de puesta": "産卵期", "Furia de la reina": "女王の怒り",
  }),
});

export function antHellText(lang, key) {
  const table = ANT_HELL_TEXT[lang];
  return table && Object.hasOwn(table, key) ? table[key] : undefined;
}
