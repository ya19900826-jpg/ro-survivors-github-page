// Lutie Snow Festival (薑餅城雪夜祭): the Christmas seasonal stage that follows the
// Lantern Festival. It plays on the native Lutie Field (xmas_fild01) with Lutie Field
// and Toy Factory residents. It keeps the Lantern Festival's waves, boss schedule and
// seasonal rules, but it is a tier 4 stage one step above the Biolab (Lv 68–72).
import { BIOLAB_GEAR } from "./standalone-biolab.js";
import { XMAS_BALL_CARDS } from "./standalone-xmas-cards.js";

export const XMAS_STAGE = "xmas";

export const XMAS_MONSTERS = Object.freeze([
  // Regulars keep their Lantern Festival roles' relative stats; XMAS_SCRIPT.mobCurve sets the level.
  { id: "cookie_xmas", name: "Christmas Cookie", level: 68, hp: 2500, speed: 135, damage: 27, exp: 17, radius: 15 },
  { id: "marin", name: "Marin", level: 68, hp: 2650, speed: 130, damage: 28, exp: 17, radius: 15 },
  { id: "garm_baby", name: "Garm Baby", level: 69, hp: 3300, speed: 130, damage: 30, exp: 19, radius: 17 },
  { id: "cookie", name: "Cookie", level: 70, hp: 3300, speed: 120, damage: 32, exp: 20, radius: 16 },
  { id: "cruiser", name: "Cruiser", level: 71, hp: 3000, speed: 55, damage: 30, exp: 20, radius: 18,
    ranged: { range: 380, cd: 2.6, warn: 0, windup: .3, radius: 0, fx: "fx_arrow", arrow: 560 } },
  { id: "mystcase", name: "Myst Case", level: 72, hp: 4300, speed: 100, damage: 36, exp: 21, radius: 18 },
  // Bosses sit one step (x1.12) above the Clock Tower and Biolab bosses. Stormy Knight is the
  // Toy Factory MVP; Ice Titan and Snowier live in the Ice Cave; the rest are the
  // client's Christmas event monsters.
  { id: "xmas_jakk", name: "Christmas Jakk", level: 70, hp: 1800000, speed: 125, damage: 106, exp: 1100, radius: 36, boss: "mini", scale: 2 },
  { id: "ice_titan", name: "Ice Titan", level: 70, hp: 2000000, speed: 45, damage: 114, exp: 1200, radius: 45, boss: "mini", scale: 2 },
  { id: "snowier", name: "Snowier", level: 71, hp: 2200000, speed: 145, damage: 136, exp: 1300, radius: 36, boss: "mini", scale: 2 },
  { id: "antonio", name: "Antonio", level: 71, hp: 2400000, speed: 100, damage: 114, exp: 1400, radius: 33, boss: "mini", scale: 2 },
  { id: "xmas_goblin", name: "Christmas Goblin", level: 72, hp: 1800000, speed: 130, damage: 123, exp: 900, radius: 33, boss: "mini", scale: 2.5, group: "xmas", aura: 0x3cb45a },
  { id: "xmas_orc", name: "Christmas Orc", level: 72, hp: 1800000, speed: 100, damage: 132, exp: 900, radius: 33, boss: "mini", scale: 2.5, group: "xmas", aura: 0xd23c3c },
  { id: "knight_of_windstorm", name: "Stormy Knight", level: 72, hp: 5250000, speed: 115, damage: 165, exp: 4400, radius: 45, boss: "mvp", scale: 1.875 },
  // Rare boss (Lutie Field's own MVP), about twice Stormy Knight like Evil Snake Lord after White Lady;
  // its pups must be killed before they reach you.
  { id: "garm", name: "Garm", level: 72, hp: 10500000, speed: 110, damage: 198, exp: 6000, radius: 48, boss: "mvp", scale: 1.6 },
  { id: "garm_pup", name: "Garm Baby", level: 72, hp: 9000, speed: 160, damage: 70, exp: 0, radius: 16, scale: 1.5, sprite: "garm_baby",
    fuse: { secs: 7, m: 2.2, mult: .95, touch: true } },
].map(def => Object.freeze(def.ranged ? { ...def, ranged: Object.freeze(def.ranged) } : def)));

// zh-TW names from the client's navigation table (navi_mob_tw.lub). The Christmas
// boss variants and Antonio are not listed there.
export const XMAS_NAMES_ZH = Object.freeze({
  Garm: "卡崙",
  "Christmas Cookie": "甜餅人", Marin: "冰波利", "Garm Baby": "卡崙寶寶", Cookie: "綠餅人", Cruiser: "玩具士兵",
  "Myst Case": "邪惡禮盒", "Ice Titan": "冰巨人", Snowier: "雪獸", "Stormy Knight": "冰暴騎士",
  "Christmas Jakk": "聖誕南瓜先生", Antonio: "安東尼奧", "Christmas Goblin": "聖誕哥布靈", "Christmas Orc": "聖誕獸人",
});

// Stage, place and NPC texts, keyed by the game's Spanish source strings.
export const XMAS_TEXTS = Object.freeze({
  "Festival de la Nieve": { en: "Snow Festival", "zh-TW": "薑餅城雪夜祭", "pt-BR": "Festival da Neve", ja: "雪夜祭" },
  Lutie: { en: "Lutie", "zh-TW": "薑餅城", "pt-BR": "Lutie", ja: "ルティエ" },
  "Campos de Lutie": { en: "Lutie Field", "zh-TW": "薑餅城原野", "pt-BR": "Campos de Lutie", ja: "ルティエフィールド" },
  "Papá Noel": { en: "Santa Claus", "zh-TW": "聖誕老人", "pt-BR": "Papai Noel", ja: "サンタクロース" },
  "Hablar con Papá Noel": { en: "Talk to Santa Claus", "zh-TW": "與聖誕老人交談", "pt-BR": "Falar com o Papai Noel", ja: "サンタクロースと話す" },
  "Nieve ligera": { en: "Light snow", "zh-TW": "小雪", "pt-BR": "Neve leve", ja: "小雪" },
  Nevada: { en: "Snowfall", "zh-TW": "下雪", "pt-BR": "Nevasca leve", ja: "雪" },
  Ventisca: { en: "Blizzard", "zh-TW": "暴風雪", "pt-BR": "Nevasca", ja: "吹雪" },
  // Boss skills and HP phases.
  "Bombas de regalo": { en: "Gift Bombs", "zh-TW": "禮物炸彈", "pt-BR": "Bombas de Presente", ja: "プレゼント爆弾" },
  "Caja sorpresa": { en: "Jack-in-the-Box", "zh-TW": "驚嚇箱", "pt-BR": "Caixa Surpresa", ja: "びっくり箱" },
  "Calabazas explosivas": { en: "Exploding Pumpkins", "zh-TW": "爆炸南瓜", "pt-BR": "Abóboras Explosivas", ja: "爆発カボチャ" },
  Carcajada: { en: "Cackle", "zh-TW": "狂笑", "pt-BR": "Gargalhada", ja: "高笑い" },
  "Tablero de regalos": { en: "Gift Checkerboard", "zh-TW": "禮物棋盤", "pt-BR": "Tabuleiro de Presentes", ja: "プレゼントの市松" },
  "Carámbanos": { en: "Icicles", "zh-TW": "冰柱墜落", "pt-BR": "Pingentes de Gelo", ja: "つらら" },
  "Pisotón helado": { en: "Frozen Stomp", "zh-TW": "冰封踐踏", "pt-BR": "Pisão Congelante", ja: "凍てつく踏みつけ" },
  "Grietas en el hielo": { en: "Cracking Ice", "zh-TW": "冰裂", "pt-BR": "Gelo Rachado", ja: "氷の亀裂" },
  "Aliento gélido": { en: "Frost Breath", "zh-TW": "冰霜吐息", "pt-BR": "Sopro Gélido", ja: "凍える息" },
  Avalancha: { en: "Avalanche", "zh-TW": "雪崩", "pt-BR": "Avalanche", ja: "雪崩" },
  "Bola de nieve": { en: "Snowball", "zh-TW": "滾雪球", "pt-BR": "Bola de Neve", ja: "雪玉" },
  "Remolino de nieve": { en: "Snow Whirl", "zh-TW": "雪旋風", "pt-BR": "Redemoinho de Neve", ja: "雪の渦" },
  "Saltos en la nieve": { en: "Snow Leaps", "zh-TW": "雪地跳躍", "pt-BR": "Saltos na Neve", ja: "雪上の跳躍" },
  "Rugido helado": { en: "Frozen Roar", "zh-TW": "冰原咆哮", "pt-BR": "Rugido Gelado", ja: "凍える咆哮" },
  Alud: { en: "Snowslide", "zh-TW": "雪崩落", "pt-BR": "Deslizamento de Neve", ja: "雪崩れ" },
  "Regalos explosivos": { en: "Exploding Presents", "zh-TW": "爆炸禮物", "pt-BR": "Presentes Explosivos", ja: "爆発プレゼント" },
  "Reparto de regalos": { en: "Present Delivery", "zh-TW": "發送禮物", "pt-BR": "Entrega de Presentes", ja: "プレゼント配り" },
  "Huida navideña": { en: "Christmas Getaway", "zh-TW": "聖誕大逃亡", "pt-BR": "Fuga de Natal", ja: "クリスマスの逃走" },
  "Sacudida del saco": { en: "Sack Shake", "zh-TW": "甩禮物袋", "pt-BR": "Sacudida do Saco", ja: "袋ゆさぶり" },
  "¡Feliz Navidad!": { en: "Merry Christmas!", "zh-TW": "聖誕快樂！", "pt-BR": "Feliz Natal!", ja: "メリークリスマス！" },
  "Pase de regalo": { en: "Gift Pass", "zh-TW": "傳遞禮物", "pt-BR": "Passe de Presente", ja: "プレゼントパス" },
  "Bolas de nieve pegajosas": { en: "Sticky Snowballs", "zh-TW": "黏雪球", "pt-BR": "Bolas de Neve Grudentas", ja: "べたべた雪玉" },
  Saltitos: { en: "Hop Hop", "zh-TW": "蹦蹦跳", "pt-BR": "Pulinhos", ja: "ぴょんぴょん" },
  "Hachazo navideño": { en: "Christmas Axe", "zh-TW": "聖誕斧擊", "pt-BR": "Machadada Natalina", ja: "クリスマスの斧" },
  "Golpes al compás": { en: "Rhythm Pounding", "zh-TW": "節奏重擊", "pt-BR": "Golpes no Compasso", ja: "リズム打ち" },
  "Pisotón": { en: "Stomp", "zh-TW": "踐踏", "pt-BR": "Pisão", ja: "踏みつけ" },
  "Storm Gust": { en: "Storm Gust", "zh-TW": "暴風雪", "pt-BR": "Nevasca", ja: "ストームガスト" },
  "Tormenta de cuchillas": { en: "Blade Storm", "zh-TW": "刃之風暴", "pt-BR": "Tempestade de Lâminas", ja: "刃の嵐" },
  "Carga del vendaval": { en: "Gale Charge", "zh-TW": "疾風衝鋒", "pt-BR": "Investida do Vendaval", ja: "疾風の突進" },
  "Viento cortante": { en: "Cutting Wind", "zh-TW": "切裂之風", "pt-BR": "Vento Cortante", ja: "切り裂く風" },
  "¡Soldados de juguete!": { en: "Toy Soldiers!", "zh-TW": "玩具士兵，上！", "pt-BR": "Soldadinhos de brinquedo!", ja: "おもちゃの兵隊！" },
  "Frente de tormenta": { en: "Storm Front", "zh-TW": "風暴前線", "pt-BR": "Frente de Tempestade", ja: "嵐の前線" },
  "Ojo de la tormenta": { en: "Eye of the Storm", "zh-TW": "風暴之眼", "pt-BR": "Olho da Tempestade", ja: "嵐の目" },
  // Gacha and Santa's panel.
  Fragmentos: { en: "Fragments", "zh-TW": "碎片", "pt-BR": "Fragmentos", ja: "かけら" },
  "Colmillo de Garm": { en: "Garm's Fang", "zh-TW": "卡崙之牙", "pt-BR": "Presa de Garm", ja: "ガルムの牙" },
  "Cada regalo da un cosmético de su colección. Un cosmético repetido da un fragmento de ese regalo, que sirve para hacer un calcetín de los deseos.": {
    en: "Each gift gives a cosmetic from its collection. A duplicate cosmetic gives a fragment of that gift, used to make a wish stocking.",
    "zh-TW": "每個禮物會開出所屬收藏中的一件造型。抽到重複的造型會變成該禮物的碎片，可以用來做許願襪。",
    "pt-BR": "Cada presente dá um cosmético da sua coleção. Um cosmético repetido dá um fragmento desse presente, que serve para fazer uma meia dos desejos.",
    ja: "プレゼントを開けると、そのコレクションのコスチュームが1つ出ます。重複したコスチュームはかけらになり、願いの靴下の材料になります。" },
  "Calcetín": { en: "Stocking", "zh-TW": "許願襪", "pt-BR": "Meia", ja: "靴下" },
  "Calcetín de los deseos": { en: "Wish stocking", "zh-TW": "許願襪", "pt-BR": "Meia dos desejos", ja: "願いの靴下" },
  "Colgar el calcetín": { en: "Hang the stocking", "zh-TW": "掛上許願襪", "pt-BR": "Pendurar a meia", ja: "靴下を吊るす" },
  "+{n} calcetín": { en: "+{n} stocking", "zh-TW": "許願襪 +{n}", "pt-BR": "+{n} meia", ja: "靴下 +{n}" },
  "Fragmentos: con ellos se hace un calcetín de los deseos": { en: "Fragments: they make a wish stocking", "zh-TW": "碎片：可以用來做許願襪",
    "pt-BR": "Fragmentos: com eles se faz uma meia dos desejos", ja: "かけら：願いの靴下の材料になります" },
  "Cuelga el calcetín con el check de encima de Jugar: se gasta uno al entrar y Garm sale en el {p} de las partidas (sin calcetín, en el {q}). En grupo no hace falta: Garm sale siempre y no se gasta calcetín.": {
    en: "Hang the stocking with the check above Play: one is used when you enter and Garm shows up in {p} of runs ({q} without one). A party needs none: Garm always shows up and no stocking is used.",
    "zh-TW": "勾選「開始遊戲」上方的選項即可掛上許願襪：進場時消耗一雙，卡崙出現的機率變為 {p}（不掛許願襪為 {q}）。組隊時不需要掛許願襪：卡崙一定會出現，也不會消耗許願襪。",
    "pt-BR": "Pendure a meia com o check acima de Jogar: gasta-se uma ao entrar e Garm aparece em {p} das partidas ({q} sem meia). Em grupo não precisa: Garm sempre aparece e nenhuma meia é gasta.",
    ja: "「プレイ」の上のチェックで靴下を吊るすと、入場時に1つ使い、ガルムが {p} の確率で出現します（なしでは {q}）。パーティーでは不要です：ガルムは必ず出現し、靴下も使いません。" },
  // Garm.
  "Aliento helado": { en: "Icy Breath", "zh-TW": "冰霜吐息", "pt-BR": "Sopro Congelante", ja: "凍てつく息" },
  "Mordisco del lobo": { en: "Wolf Bite", "zh-TW": "狼咬", "pt-BR": "Mordida do Lobo", ja: "狼の牙" },
  "Embestida helada": { en: "Frozen Rush", "zh-TW": "冰原突進", "pt-BR": "Investida Gelada", ja: "凍える突進" },
  "¡Cachorros!": { en: "Pups!", "zh-TW": "卡崙寶寶，上！", "pt-BR": "Filhotes!", ja: "子狼たち！" },
  "Ceguera de la nieve": { en: "Snow Blindness", "zh-TW": "雪盲", "pt-BR": "Cegueira da Neve", ja: "雪盲" },
  "Aullido helado": { en: "Frozen Howl", "zh-TW": "冰原長嚎", "pt-BR": "Uivo Gelado", ja: "凍える遠吠え" },
  "La manada": { en: "The Pack", "zh-TW": "狼群", "pt-BR": "A Matilha", ja: "群れ" },
  "Invierno eterno": { en: "Endless Winter", "zh-TW": "永恆寒冬", "pt-BR": "Inverno Eterno", ja: "終わらぬ冬" },
  "Algo despierta en la nieve…": { en: "Something stirs in the snow…", "zh-TW": "雪地裡有什麼甦醒了……", "pt-BR": "Algo desperta na neve…", ja: "雪の中で何かが目覚める…" },
  "¡Garm ha despertado!": { en: "Garm has awakened!", "zh-TW": "卡崙甦醒了！", "pt-BR": "Garm despertou!", ja: "ガルムが目覚めた！" },
  "¡Ceguera de la nieve! Ve junto al árbol o a una corona encendidos": { en: "Snow blindness! Go to the lit tree or a wreath",
    "zh-TW": "雪盲！走到亮著的聖誕樹或花圈旁", "pt-BR": "Cegueira da neve! Vá até a árvore ou uma guirlanda acesas", ja: "雪盲！灯ったツリーかリースのそばへ" },
  "¡Vuelves a ver!": { en: "You can see again!", "zh-TW": "視線恢復了！", "pt-BR": "Você voltou a enxergar!", ja: "視界が戻った！" },
  "Regalo de Navidad": { en: "Christmas Gift", "zh-TW": "聖誕禮物", "pt-BR": "Presente de Natal", ja: "クリスマスプレゼント" },
  "Regalo de Stormy Knight": { en: "Stormy Knight's Gift", "zh-TW": "冰暴騎士的禮物", "pt-BR": "Presente do Stormy Knight", ja: "ストームナイトの贈り物" },
  "Temporada de Navidad · Lutie": { en: "Christmas season · Lutie", "zh-TW": "聖誕季 · 薑餅城", "pt-BR": "Temporada de Natal · Lutie", ja: "クリスマスシーズン · ルティエ" },
  "Cada regalo da un cosmético de su colección. Un cosmético repetido da un fragmento de ese regalo.": {
    en: "Each gift gives a cosmetic from its collection. A duplicate cosmetic gives a fragment of that gift.",
    "zh-TW": "每個禮物會開出所屬收藏中的一件造型。抽到重複的造型會變成該禮物的碎片。",
    "pt-BR": "Cada presente dá um cosmético da sua coleção. Um cosmético repetido dá um fragmento desse presente.",
    ja: "プレゼントを開けると、そのコレクションのコスチュームが1つ出ます。重複したコスチュームはそのプレゼントのかけらになります。" },
  "Sale en el {ball}: ábrelo con Papá Noel en la plaza.": {
    en: "Comes from the {ball}: open it with Santa Claus in the plaza.", "zh-TW": "從{ball}開出：到廣場找聖誕老人打開。",
    "pt-BR": "Vem do {ball}: abra com o Papai Noel na praça.", ja: "{ball}から出ます。広場のサンタクロースで開けられます。" },
  "Sale al repetir un cosmético de su regalo con Papá Noel.": {
    en: "Comes from a duplicate cosmetic of its gift, opened with Santa Claus.", "zh-TW": "在聖誕老人那裡開禮物抽到重複造型時獲得。",
    "pt-BR": "Vem de um cosmético repetido do seu presente, aberto com o Papai Noel.", ja: "サンタクロースでプレゼントを開け、コスチュームが重複すると手に入ります。" },
});

export function registerXmasTexts(dictionaries) {
  for (const [source, byLang] of Object.entries(XMAS_TEXTS)) {
    for (const [lang, text] of Object.entries(byLang)) {
      if (dictionaries[lang] && !Object.hasOwn(dictionaries[lang], source)) dictionaries[lang][source] = text;
    }
  }
}

// Tier 4 gear: each regular drops the Biolab first job's table (one defensive item and one
// accessory) for the role closest to it. Cards are not aliased.
export const XMAS_GEAR_ROLES = Object.freeze({
  cookie_xmas: "whikebain", marin: "erend", garm_baby: "ygnizem", cookie: "armaia", cruiser: "kavac", mystcase: "rawrel",
});
export const XMAS_GEAR_DROPS = Object.freeze(Object.fromEntries(Object.entries(XMAS_GEAR_ROLES).map(([id, source]) =>
  [id, Object.freeze(BIOLAB_GEAR[source].map(row => Object.freeze({ ...row })))])));

export function registerXmasGearDrops(table) {
  for (const [id, rows] of Object.entries(XMAS_GEAR_DROPS)) {
    if (!Object.hasOwn(table, id)) table[id] = rows.map(row => ({ ...row }));
  }
}

// The Lantern Festival's waves with each role swapped for its Lutie counterpart.
const ROLES = { leaf_cat: "cookie_xmas", the_paper: "marin", kapha: "garm_baby", chung_e: "cookie", stone_shooter: "cruiser", iron_fist: "mystcase" };
export const XMAS_WAVES = Object.freeze([
  { from: 0, to: 90, pool: ["leaf_cat", "the_paper"], perSecond: 1.2, maxAlive: 55 },
  { from: 90, to: 180, pool: ["leaf_cat", "the_paper", "kapha"], perSecond: 2, maxAlive: 97 },
  { from: 180, to: 330, pool: ["the_paper", "kapha", "chung_e", "stone_shooter"], perSecond: 2.8, maxAlive: 138 },
  { from: 330, to: 540, pool: ["kapha", "chung_e", "stone_shooter", "iron_fist"], perSecond: 3.6, maxAlive: 193 },
  { from: 540, to: 720, pool: ["chung_e", "iron_fist", "stone_shooter", "leaf_cat"], perSecond: 4.6, maxAlive: 248 },
  { from: 720, to: 1020, pool: ["iron_fist", "chung_e", "kapha", "stone_shooter", "the_paper"], perSecond: 7.7, maxAlive: 358 },
].map(wave => Object.freeze({ ...wave, pool: Object.freeze(wave.pool.map(id => ROLES[id])) })));

// Same timings and fixed-difficulty season rules as the Lantern Festival, at tier 4 strength.
// Kept mutable like the bundle's own stage scripts.
export const XMAS_SCRIPT = {
  map: "xmas_fild01", bgm: "xmas", waves: XMAS_WAVES, runLength: 1020, jobCap: 49, jobExp: 3, charExp: .02, season: true,
  // The map centre is a dense pine wood; start on the open snowfield south-west of it.
  start: [103, 169],
  bosses: [
    { t: 150, id: "xmas_jakk" }, { t: 300, id: "ice_titan" }, { t: 450, id: "snowier" }, { t: 600, id: "antonio" },
    { t: 720, id: "xmas_goblin" }, { t: 720, id: "xmas_orc" }, { t: 840, id: "knight_of_windstorm" },
  ],
  bossLull: 15,
  ramp: { hp: .104, damage: .3, gems: .25, full: 450, early: { hp: .24, until: 60 } },
  // Regulars follow Payon Cave's curve one step (x1.12) above the Biolab (Lv 64–68), i.e. Lv 68–72. The curve
  // replaces the Lantern Festival's own climb, so the stage sets no climb or hpClimb.
  mobCurve: { like: "payon_cave", mult: 1.3 * 1.15 * 1.1 * 1.12 ** 8, hpMult: 1.1 },
  // Garm may follow Stormy Knight, like Evil Snake Lord follows White Lady (more often with a wish stocking).
  rare: { id: "garm", t: 846, chance: .2 },
  // Solo HP before the standard 95% expedition adjustment and the Easy/Normal scale.
  bossHp: Object.fromEntries(["xmas_jakk", "ice_titan", "snowier", "antonio", "xmas_goblin", "xmas_orc", "knight_of_windstorm", "garm"]
    .map(id => [id, XMAS_MONSTERS.find(def => def.id === id).hp])),
  mobDmg: .75, gemExp: .42,
};

// Kept out of the Ms008 boss arena until the design decides (after Garm) whether they join it.
export const XMAS_BOSS_IDS = Object.freeze([...XMAS_SCRIPT.bosses.map(boss => boss.id), XMAS_SCRIPT.rare.id]);

// Stage list entry (main bundle's stage table), Spanish source strings like the rest.
// Tier 4 and Lv 68–72: gear rolls tier 3+ quality at item level 72, bosses drop skill jewels and enrage at 50%.
export const XMAS_STAGE_ENTRY = Object.freeze({ id: XMAS_STAGE, name: "Festival de la Nieve", place: "Lutie", levels: "68–72", tier: 4, gsMin: 0 });

// Santa stands to the right of the Lantern Festival host, far enough that each keeps its own talk prompt.
export const XMAS_NPC = Object.freeze({ id: "xmas", sprite: "npc_santa", name: "Papá Noel", talk: "Hablar con Papá Noel", x: 517, y: 150, dir: 0 });

// ── Weather ────────────────────────────────────────────────────────────────
// Lutie Field already gets the fields' day/night and weather cycle; it snows
// there instead of raining. "rain" is the snowfall intensity, so the cycle's
// own tint and fog blending keep working. A blizzard closes in: a whiteout that
// leaves a clear circle around the player and hides the edges of the screen.
export const XMAS_WEATHER_MAP = "xmas_fild01";
export const XMAS_WEATHER = Object.freeze({
  clear: Object.freeze({ name: "Despejado", weight: 28, fog: .3, rain: 0, dark: 0, wind: .1, lightning: 0 }),
  cloudy: Object.freeze({ name: "Nublado", weight: 22, fog: .38, rain: 0, dark: .18, wind: .45, lightning: 0 }),
  fog: Object.freeze({ name: "Niebla", weight: 10, fog: .8, rain: 0, dark: .1, wind: .1, lightning: 0 }),
  light_snow: Object.freeze({ name: "Nieve ligera", weight: 16, fog: .4, rain: .3, dark: .08, wind: .15, lightning: 0 }),
  snow: Object.freeze({ name: "Nevada", weight: 14, fog: .48, rain: .65, dark: .15, wind: .3, lightning: 0 }),
  blizzard: Object.freeze({ name: "Ventisca", weight: 8, fog: .82, rain: 1.2, dark: .3, wind: 1, lightning: 0 }),
});

// Omen tint: env = [r keep, r add, g keep, g add, b keep, b add] at full omen; fog = target colour.
export const XMAS_AURORA = Object.freeze({ env: Object.freeze([.4, .03, .7, .14, .6, .12]), fog: Object.freeze([.07, .3, .24]) });

// makeSprite(canvas) builds a screen sprite with the game's own renderer classes.
export function applyXmasWeather(atmosphere, mapName, makeSprite) {
  if (atmosphere && mapName === XMAS_WEATHER_MAP) {
    atmosphere.snow = true;
    // Garm's summoning turns the sky aurora green (Evil Snake Lord's turns it purple).
    atmosphere.omenTint = XMAS_AURORA;
    if (makeSprite && typeof document !== "undefined") {
      // Blizzard: clear around the player, white at the edges. Snow blindness: only a small clear circle.
      atmosphere.whiteout = makeSprite(whiteoutCanvas([[0, 0], [.32, 0], [.62, .7], [1, .97]]));
      atmosphere.blindout = makeSprite(whiteoutCanvas([[0, 0], [.08, 0], [.26, .9], [.4, 1], [1, 1]]));
      for (const sprite of [atmosphere.whiteout, atmosphere.blindout]) {
        sprite.anchor?.set(.5);
        sprite.alpha = 0;
        atmosphere.view.addChildAt(sprite, 0);
      }
    }
    atmosphere.table = XMAS_WEATHER;
    atmosphere.flakes = [];
    if (!XMAS_WEATHER[atmosphere.weather]) atmosphere.weather = "clear";
    atmosphere.cur = { ...XMAS_WEATHER[atmosphere.weather] };
  }
  return atmosphere;
}

function whiteoutCanvas(stops) {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 256;
  const ctx = canvas.getContext("2d"), gradient = ctx.createRadialGradient(128, 128, 0, 128, 128, 128);
  for (const [at, alpha] of stops) gradient.addColorStop(at, `rgba(236,242,250,${alpha})`);
  ctx.fillStyle = gradient; ctx.fillRect(0, 0, 256, 256);
  return canvas;
}

// How much the blizzard closes in: none in light snow, full in a blizzard.
export function xmasWhiteout(intensity) {
  return Math.max(0, Math.min(.92, (intensity - .6) * 1.4));
}

const FLAKE_AREA = 1800;
function newFlake(width, height, anywhere, heavy) {
  const r = (.8 + Math.random() * 2.2) * (heavy ? 1.5 : 1);
  return { x: Math.random() * (width + 120) - 60, y: anywhere ? Math.random() * height : -6 - Math.random() * 40,
    r, fall: 30 + r * 26 + Math.random() * 20, phase: Math.random() * Math.PI * 2 };
}

// Replaces the rain streaks: screen-space flakes that drift with the wind.
export function drawXmasSnow(atmosphere, dt, width, height) {
  const g = atmosphere.rainG, flakes = atmosphere.flakes;
  const n = atmosphere.rainNow(), wind = atmosphere.cur.wind, time = atmosphere.time;
  const count = Math.round(Math.pow(n, .85) * width * height / FLAKE_AREA);
  const heavy = n > .9;
  while (flakes.length < count) flakes.push(newFlake(width, height, true, heavy));
  if (flakes.length > count) flakes.length = count;
  if (atmosphere.whiteout) {
    const sprite = atmosphere.whiteout;
    sprite.position.set(width / 2, height / 2);
    sprite.width = width * 1.3; sprite.height = height * 1.3;
    // Follows the weather itself, not the flickering snowfall; off when weather effects are off.
    sprite.alpha = n > 0 ? xmasWhiteout(atmosphere.cur.rain) : 0;
  }
  if (atmosphere.blindout) {
    // Garm's snow blindness: a much smaller clear circle, whatever the weather or setting.
    const sprite = atmosphere.blindout, side = Math.max(width, height) * 1.6;
    sprite.position.set(width / 2, height / 2);
    sprite.width = sprite.height = side;
    sprite.alpha = atmosphere.blind ? 1 : 0;
  }
  g.clear();
  if (!flakes.length) return;
  const gust = 1 + wind * .8;
  for (const flake of flakes) {
    flake.y += flake.fall * gust * dt;
    flake.x += (-wind * flake.fall * .9 + Math.sin(time * 1.3 + flake.phase) * 16) * dt;
    if (flake.y > height + 6 || flake.x < -60 || flake.x > width + 60) Object.assign(flake, newFlake(width, height, false, heavy));
    g.circle(flake.x, flake.y, flake.r);
  }
  g.fill({ color: 0xffffff, alpha: Math.min(.9, .55 + n * .3) });
}

// ── Icy snowfield ──────────────────────────────────────────────────────────
// Frozen patches on the open snowfield around the start, all fully walkable.
// On the ice the player keeps sliding after letting go and turns slowly;
// knocked-back monsters slide further.
export const XMAS_ICE = Object.freeze([
  Object.freeze({ x: 3920, y: 5232, r: 288 }),
  Object.freeze({ x: 2704, y: 5904, r: 224 }),
  Object.freeze({ x: 3216, y: 4496, r: 256 }),
]);
const ICE_GRIP = .35; // seconds for the slide to catch up with the input
const ICE_KNOCKBACK = .35; // knockback decays this much slower (as an exponent)

// Ice Titan's Frozen Stomp leaves temporary patches (game.xmasIceTemp) on top of the fixed ones.
const inside = (x, y, patch) => (x - patch.x) ** 2 + (y - patch.y) ** 2 < patch.r * patch.r;
export function xmasOnIce(x, y, game) {
  return XMAS_ICE.some(patch => inside(x, y, patch))
    || !!game?.xmasIceTemp?.some(patch => patch.until > game.time && inside(x, y, patch));
}

export function addXmasIce(game, x, y, r, secs) {
  const patch = { x, y, r, until: game.time + secs, decal: null };
  if (typeof game.zoneDecal === "function") {
    patch.decal = game.zoneDecal("circle");
    patch.decal.setTint(.7, .9, 1);
    patch.decal.x = x; patch.decal.y = y; patch.decal.w = patch.decal.h = 2 * r;
    patch.decal.progress = 1; patch.decal.alpha = .5;
  }
  (game.xmasIceTemp ??= []).push(patch);
  return patch;
}

// Fade the temporary patches out over their last second and drop them.
function meltIce(game) {
  if (!game.xmasIceTemp?.length) return;
  game.xmasIceTemp = game.xmasIceTemp.filter(patch => {
    const left = patch.until - game.time;
    if (left > 0) { if (patch.decal) patch.decal.alpha = .5 * Math.min(1, left); return true; }
    patch.decal?.dispose();
    return false;
  });
}

function showIce(game) {
  if (game.xmasIce || typeof game.zoneDecal !== "function") return;
  game.xmasIce = XMAS_ICE.map(patch => {
    const decal = game.zoneDecal("circle");
    decal.setTint(.7, .9, 1);
    decal.x = patch.x; decal.y = patch.y; decal.w = decal.h = 2 * patch.r;
    decal.progress = 1; decal.alpha = .5;
    return decal;
  });
}

// Player movement: returns the direction to move this frame.
export function xmasIceStep(game, dx, dy, dt) {
  if (game.stageId !== XMAS_STAGE) return [dx, dy];
  showIce(game);
  meltIce(game);
  const player = game.player;
  if (!xmasOnIce(player.x, player.y, game)) { game.xmasSlide = null; return [dx, dy]; }
  const slide = game.xmasSlide ?? { x: dx, y: dy };
  const k = 1 - Math.exp(-dt / ICE_GRIP);
  slide.x += (dx - slide.x) * k; slide.y += (dy - slide.y) * k;
  if (Math.hypot(slide.x, slide.y) < .02) slide.x = slide.y = 0;
  game.xmasSlide = slide;
  return [slide.x, slide.y];
}

// Monster knockback friction per frame.
export function xmasIceFriction(game, enemy, friction) {
  // Knockback this small no longer moves anyone, so skip looking for ice.
  if (Math.abs(enemy.kx) <= 1e-30 && Math.abs(enemy.ky) <= 1e-30) return friction;
  return game.stageId === XMAS_STAGE && xmasOnIce(enemy.x, enemy.y, game) ? friction ** ICE_KNOCKBACK : friction;
}

// ── Gacha ──────────────────────────────────────────────────────────────────
// The Snow Festival drops gift balls like the Lantern Festival drops its balls, and they
// open the same way: a cosmetic from the ball's collection (a duplicate leaves a fragment).
// They take the next ball indices after the Lantern Festival's 0–2; the Lantern Festival
// keeps its own list, so its host and panel are unchanged.
export const XMAS_BALLS = Object.freeze([
  Object.freeze({ index: 3, item: 12355, fragment: 6098, name: "Regalo de Navidad", glow: 0x3cb45a }),
  Object.freeze({ index: 4, item: 22685, fragment: 12812, name: "Regalo de Stormy Knight", glow: 0x9fd8ff }),
  Object.freeze({ index: 5, item: 7036, fragment: 6256, name: "Colmillo de Garm", glow: 0xd8f4ff }),
]);
export const XMAS_BALL_IDS = Object.freeze(XMAS_BALLS.map(ball => ball.index));
// Five bosses (the duo counts once) give the Christmas Gift; Stormy Knight and Garm their own.
export const XMAS_BALL_BOSSES = Object.freeze({
  xmas_jakk: 3, ice_titan: 3, snowier: 3, antonio: 3, xmas_goblin: 3, xmas_orc: 3, knight_of_windstorm: 4, garm: 5,
});

// The wish stocking (the Lantern Festival's incense): crafted from fragments at Santa's, hung before a
// solo run, it makes Garm show up every time instead of in 20% of runs. One per run. A party needs
// none: like Evil Snake Lord, Garm always shows up and nobody's stocking is used.
export const XMAS_STOCKING = Object.freeze({ item: 7219, costs: Object.freeze({ 3: 20, 4: 10, 5: 5 }), chance: 1 });

// Garm Baby pet. The original client has no such pet, so it is keyed by the monster that drops its
// egg (only Garm, the stage's rare MVP, at the usual 1% boss rate times the loot multiplier) and drawn
// with the native Garm Baby monster sprite (sprites/garm_pet, scripts/build-garm-pet.py).
export const XMAS_GARM_EGG = 9150;
export const XMAS_GARM_PET = Object.freeze({
  petName: "Garm Baby",
  festivalStage: XMAS_STAGE,
  // Garm Baby's 68 px frames at 80%: a little larger than the small pets, well below Maya.
  scale: .8,
  canDrop(game, enemy) {
    return game.localStageLoot && game.stageId === XMAS_STAGE && enemy.def.id === "garm" && enemy.def.boss === "mvp";
  },
  hint(text) {
    return text(
      "Derrota a Garm en el Festival de la Nieve: un 1% de probabilidad base de que caiga el huevo de Garm Baby.",
      "Defeat Garm in the Snow Festival for a 1% base chance to drop the Garm Baby egg.",
      "在薑餅城雪夜祭擊敗卡崙，有 1% 基礎機率掉落卡崙寶寶寵物蛋。",
      "Derrote Garm no Festival da Neve para ter 1% de chance base de obter o ovo de Garm Baby.",
      "雪夜祭でガルムを倒すと、基本確率1%でGarm Babyの卵をドロップします。"
    );
  },
});

// Christmas headgear from the client (scripts/build_xmas_cosmetics.py), as appearance-only cosmetics.
export const XMAS_COSMETICS = Object.freeze([
  ...[2236, 5381, 5382, 5384, 5738, 5742, 18671, 19413, 19955, 19686, 19976, 20222, 31132, 400232].map(id => ({ id, slot: "head_top", ball: 3 })),
  { id: 5811, slot: "head_low", ball: 3 },
  ...[31908, 400558, 400585, 19685, 20269].map(id => ({ id, slot: "head_top", ball: 4 })),
  { id: 5610, slot: "head_mid", ball: 4 }, { id: 420428, slot: "head_low", ball: 4 },
  ...[19543, 31620, 400708].map(id => ({ id, slot: "head_top", ball: 5 })),
  { id: 31179, slot: "head_mid", ball: 5 }, { id: 20071, slot: "head_low", ball: 5 }, { id: 18903, slot: "head_low", ball: 5 },
].map(cosmetic => Object.freeze(cosmetic)));

// Item names (manifest English → other languages); zh-TW from the client's iteminfo.
export const XMAS_ITEM_NAMES = Object.freeze({
  "Santa's Hat": { "zh-TW": "聖誕帽", "pt-BR": "Gorro de Papai Noel", ja: "サンタの帽子" },
  "Santa Poring Hat": { "zh-TW": "聖誕波利帽子", "pt-BR": "Chapéu de Poring Noel", ja: "サンタポリン帽" },
  "Bell Ribbon": { "zh-TW": "鈴鐺髮帶", "pt-BR": "Laço de Sino", ja: "鈴のリボン" },
  "Pompom Santa Hat": { "zh-TW": "雙絨球聖誕帽", "pt-BR": "Gorro de Natal com Pompons", ja: "ぼんぼりサンタ帽" },
  "Snowman Hat": { "zh-TW": "雪人帽子", "pt-BR": "Chapéu de Boneco de Neve", ja: "雪だるま帽" },
  "Rudolph Santa Hat": { "zh-TW": "魯道夫的聖誕帽", "pt-BR": "Gorro de Natal da Rudolph", ja: "ルドルフのサンタ帽" },
  "Rudolph Hairband": { "zh-TW": "聖誕麋鹿髮飾", "pt-BR": "Tiara de Rena", ja: "ルドルフのカチューシャ" },
  "Snowflake Tiara": { "zh-TW": "雪花飄飄帽", "pt-BR": "Tiara de Floco de Neve", ja: "雪の結晶のティアラ" },
  "Mini Christmas Tree": { "zh-TW": "閃閃發光聖誕樹", "pt-BR": "Mini Árvore de Natal", ja: "ミニクリスマスツリー" },
  "Santa Doll Hairband": { "zh-TW": "聖誕玩偶髮箍", "pt-BR": "Tiara de Boneco de Papai Noel", ja: "サンタ人形のカチューシャ" },
  "Cat Santa Hat": { "zh-TW": "貓咪聖誕帽", "pt-BR": "Gorro de Natal de Gato", ja: "猫のサンタ帽" },
  "Blue Pompom Santa Hat": { "zh-TW": "藍色雙絨球聖誕帽", "pt-BR": "Gorro de Natal Azul com Pompons", ja: "青いぼんぼりサンタ帽" },
  "Christmas Wreath Hat": { "zh-TW": "聖誕花環帽", "pt-BR": "Chapéu de Guirlanda de Natal", ja: "クリスマスリースの帽子" },
  "Glowing Santa Poring": { "zh-TW": "閃亮的聖誕波利帽子", "pt-BR": "Poring Noel Brilhante", ja: "光るサンタポリン" },
  "Crushed Snowman": { "zh-TW": "愁眉苦臉雪人", "pt-BR": "Boneco de Neve Amassado", ja: "つぶれた雪だるま" },
  "Santa's Beard": { "zh-TW": "聖誕老人鬍鬚", "pt-BR": "Barba de Papai Noel", ja: "サンタのひげ" },
  "Antler Top Hat": { "zh-TW": "聖誕鹿角頭飾", "pt-BR": "Cartola de Chifres", ja: "鹿角の紳士帽" },
  "Snow Head": { "zh-TW": "雪人DIY", "pt-BR": "Cabeça de Neve", ja: "手作り雪だるま" },
  "Christmas Snowman Hat": { "zh-TW": "聖誕雪人帽", "pt-BR": "Chapéu de Boneco de Natal", ja: "クリスマス雪だるま帽" },
  "White Fox Ear Bell Ribbon": { "zh-TW": "白狐狸耳鈴鐺髮帶", "pt-BR": "Laço de Sino com Orelhas de Raposa Branca", ja: "白狐耳の鈴リボン" },
  "Ice Wing Ears": { "zh-TW": "冰晶耳翅", "pt-BR": "Orelhas de Asas de Gelo", ja: "氷の翼の耳" },
  "Frosty Breath": { "zh-TW": "雪花氣息", "pt-BR": "Hálito Gelado", ja: "冷たい吐息" },
  "Wolf Hood": { "zh-TW": "天狼保暖毛帽", "pt-BR": "Capuz de Lobo", ja: "狼のフード" },
  "Snow Fox": { "zh-TW": "雪狐", "pt-BR": "Raposa da Neve", ja: "雪ギツネ" },
  "Wolf Officer Hat": { "zh-TW": "狼將軍帽", "pt-BR": "Chapéu de Oficial Lobo", ja: "狼将軍の帽子" },
  "Wolf Masquerade": { "zh-TW": "野狼假面", "pt-BR": "Máscara de Lobo", ja: "狼の仮面" },
  "Warg in Mouth": { "zh-TW": "嘴刁灰狼", "pt-BR": "Lobo na Boca", ja: "くわえたワーグ" },
  "Frozen Rose": { "zh-TW": "冰霜玫瑰", "pt-BR": "Rosa Congelada", ja: "凍てつくバラ" },
  "Garm's Fang": { "zh-TW": "卡崙之牙", "pt-BR": "Presa de Garm", ja: "ガルムの牙" },
  "Ice Fragment": { "zh-TW": "碎冰塊", "pt-BR": "Fragmento de Gelo Puro", ja: "氷のかけら" },
  "Wish Stocking": { "zh-TW": "許願襪", "pt-BR": "Meia dos Desejos", ja: "願いの靴下" },
  "Garm Baby Egg": { "zh-TW": "卡崙寶寶寵物蛋", "pt-BR": "Ovo de Garm Baby", ja: "Garm Babyの卵" },
  "Christmas Gift": { "zh-TW": "聖誕節禮物", "pt-BR": "Presente de Natal", ja: "クリスマスプレゼント" },
  "Stormy Knight's Gift": { "zh-TW": "冰暴騎士的禮物", "pt-BR": "Presente do Stormy Knight", ja: "ストームナイトの贈り物" },
  "Snow Crystal": { "zh-TW": "雪的結晶", "pt-BR": "Cristal de Neve", ja: "雪の結晶" },
  "Frost Shard": { "zh-TW": "冰霜碎片", "pt-BR": "Fragmento de Gelo", ja: "霜のかけら" },
});

export function registerXmasItemNames(dictionaries) {
  for (const [name, byLang] of Object.entries(XMAS_ITEM_NAMES)) {
    for (const [lang, text] of Object.entries(byLang)) {
      if (dictionaries[lang] && !Object.hasOwn(dictionaries[lang], name)) dictionaries[lang][name] = text;
    }
  }
}

// Adds the Christmas balls to the Lantern Festival's tables (ball item, fragment, name,
// cards and boss drops); their incense cost stays unset, as they have no incense.
export function extendFestivalTables({ items, fragments, names, cards, bosses }) {
  for (const ball of XMAS_BALLS) {
    items[ball.index] = ball.item;
    fragments[ball.index] = ball.fragment;
    names[ball.index] = ball.name;
    // Boss cards (standalone-xmas-cards.js), as the Lantern Festival balls hold theirs.
    cards[ball.index] = [...(XMAS_BALL_CARDS[ball.index] ?? [])];
  }
  Object.assign(bosses, XMAS_BALL_BOSSES);
}

// Santa's panel: the Festival Host's gacha and collection, for the Christmas balls only.
export const XMAS_PANEL = Object.freeze({
  balls: XMAS_BALL_IDS, stock: XMAS_STOCKING.item, costs: XMAS_STOCKING.costs,
  stockChance: XMAS_STOCKING.chance, rareChance: XMAS_SCRIPT.rare.chance,
  title: "Festival de la Nieve", subtitle: "Temporada de Navidad · Lutie",
  hint: "Cada regalo da un cosmético de su colección. Un cosmético repetido da un fragmento de ese regalo, que sirve para hacer un calcetín de los deseos.",
  stockTab: "Calcetín", stockName: "Calcetín de los deseos", stockLight: "Colgar el calcetín",
  stockMade: "+{n} calcetín", fragments: "Fragmentos: con ellos se hace un calcetín de los deseos",
  stockHint: "Cuelga el calcetín con el check de encima de Jugar: se gasta uno al entrar y Garm sale en el {p} de las partidas (sin calcetín, en el {q}). En grupo no hace falta: Garm sale siempre y no se gasta calcetín.",
});

// Snow blindness (Garm): lifts on its own, or at once beside a lit light (the star tree or a wreath).
export const XMAS_BLIND = Object.freeze({ secs: 7, clearRadius: 260 });
export function xmasBlindStep(game) {
  const sky = game.atmosphere;
  let cleared = false;
  if (game.xmasBlindUntil > game.time && sky?.lights?.some(light => Math.hypot(light.x - game.player.x, light.y - game.player.y) < XMAS_BLIND.clearRadius)) {
    game.xmasBlindUntil = 0; cleared = true;
  }
  if (sky) sky.blind = game.xmasBlindUntil > game.time;
  return cleared;
}

// Extension translations (extensions/builtins.js): the UI texts above plus the zh-TW monster names,
// grouped by language as the registry expects.
export const XMAS_TRANSLATIONS = Object.freeze(Object.fromEntries(["en", "zh-TW", "pt-BR", "ja"].map(lang => [lang, Object.freeze({
  ...Object.fromEntries(Object.entries(XMAS_TEXTS).filter(([, byLang]) => byLang[lang]).map(([source, byLang]) => [source, byLang[lang]])),
  ...(lang === "zh-TW" ? XMAS_NAMES_ZH : {}),
})])));
