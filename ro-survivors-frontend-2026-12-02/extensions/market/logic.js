// NPC 交易所純邏輯：價格、驗證、交易套用。
// 不碰 DOM / localStorage，方便單元測試。所有交易函式都回傳新物件，
// 不修改傳入的 account；形狀異常直接 throw，呼叫端不得寫入。

export const ACCOUNT_KEY = "ro-survivors.account.v1";
export const CHARACTERS_KEY = "ro-survivors.characters.v1";
export const MARKET_KEY = "ro-survivors.market.v1";
export const BACKUP_KEY = "ro-survivors.market.backup.v1";

const isRecord = v => v !== null && typeof v === "object" && !Array.isArray(v);
const isFinite = v => typeof v === "number" && Number.isFinite(v);
const clampInt = (v, lo, hi) => Math.min(hi, Math.max(lo, Math.trunc(isFinite(v) ? v : lo)));

export class MarketError extends Error {}

// ---- 形狀驗證（比照遊戲 save-transfer 的 validGear / validAccount） ----
export function validGear(item) {
  return isRecord(item)
    && typeof item.uid === "string" && item.uid.length > 0 && item.uid.length <= 96
    && isFinite(item.itemId)
    && ["quality", "refine", "tier", "ilvl"].every(k => item[k] === undefined || isFinite(item[k]))
    && Array.isArray(item.cards) && item.cards.every(c => c === null || isFinite(c))
    && (item.affixes === undefined || (Array.isArray(item.affixes) && item.affixes.every(a => isRecord(a) && isFinite(a.value))))
    && (item.jewels === undefined || (Array.isArray(item.jewels) && item.jewels.every(j => j === null || typeof j === "string")));
}

const isNumberMap = v => isRecord(v) && Object.values(v).every(isFinite);

export function validateAccount(account) {
  if (!isRecord(account)) throw new MarketError("倉庫存檔形狀異常，已中止交易");
  for (const k of ["cards", "materials", "jewels"]) {
    if (account[k] !== undefined && !isNumberMap(account[k])) {
      throw new MarketError(`倉庫欄位 ${k} 形狀異常，已中止交易`);
    }
  }
  for (const k of ["kafra", "dust"]) {
    if (account[k] !== undefined && !isFinite(account[k])) {
      throw new MarketError(`倉庫欄位 ${k} 形狀異常，已中止交易`);
    }
  }
  if (account.inventory !== undefined
      && !(Array.isArray(account.inventory) && account.inventory.every(validGear))) {
    throw new MarketError("倉庫裝備清單形狀異常，已中止交易");
  }
  if (account.unlocks !== undefined && !Array.isArray(account.unlocks)) {
    throw new MarketError("倉庫欄位 unlocks 形狀異常，已中止交易");
  }
  return account;
}

export function equippedUids(characters) {
  const set = new Set();
  if (characters === undefined || characters === null) return set;
  if (!Array.isArray(characters)) throw new MarketError("角色存檔形狀異常，已中止交易");
  for (const ch of characters) {
    if (!isRecord(ch)) throw new MarketError("角色存檔形狀異常，已中止交易");
    if (ch.equipped === undefined) continue;
    if (!isRecord(ch.equipped)) throw new MarketError("角色裝備欄位形狀異常，已中止交易");
    for (const uid of Object.values(ch.equipped)) {
      if (typeof uid === "string" && uid) set.add(uid);
    }
  }
  return set;
}

// 正規化一份可寫回的 account：spread 保留未知欄位，缺欄位補預設。
function normalize(account) {
  validateAccount(account);
  return {
    ...account,
    inventory: [...(account.inventory ?? [])],
    cards: { ...(account.cards ?? {}) },
    materials: { ...(account.materials ?? {}) },
    jewels: { ...(account.jewels ?? {}) },
    kafra: account.kafra ?? 0,
  };
}

// ---- 價格 ----
// quality 0..5、tier 1..4（依遊戲測試資料）。賣價設上限防灌水。
const QUALITY_BASE = [8, 20, 45, 100, 220, 500];
const TIER_MULT = [1, 1.6, 2.6, 4.2];
export const GEAR_SELL_CAP = 5000;

export function gearSellPrice(gear) {
  if (!validGear(gear)) throw new MarketError("裝備資料異常，無法定價");
  const quality = clampInt(gear.quality ?? 0, 0, 5);
  const tier = clampInt(gear.tier ?? 1, 1, 4);
  const refine = clampInt(gear.refine ?? 0, 0, 15);
  const ilvl = clampInt(gear.ilvl ?? 0, 0, 100);
  const affixes = Math.min(Array.isArray(gear.affixes) ? gear.affixes.length : 0, 6);
  const raw = QUALITY_BASE[quality] * TIER_MULT[tier - 1]
    * (1 + refine * 0.15) * (1 + ilvl / 100) * (1 + affixes * 0.1);
  return Math.min(GEAR_SELL_CAP, Math.max(5, Math.round(raw)));
}

// 卡片/材料賣價表（id 為遊戲數字 id）；未列入用預設價，確認對話框會提示。
export const CARD_SELL_PRICES = {
  4001: 30, 4002: 30, 4003: 35, 4004: 35, 4006: 40,
  4007: 40, 4008: 45, 4009: 45, 4010: 50, 4012: 55,
  4014: 60, 4015: 60, 4016: 65, 4017: 70, 4019: 80,
};
export const CARD_SELL_DEFAULT = 120;

export const MATERIAL_SELL_PRICES = {
  1010: 15, 1011: 40, 984: 120, 985: 120, 715: 25, 717: 25,
};
export const MATERIAL_SELL_DEFAULT = 10;

export function cardSellPrice(id) {
  return CARD_SELL_PRICES[id] ?? CARD_SELL_DEFAULT;
}
export function materialSellPrice(id) {
  return MATERIAL_SELL_PRICES[id] ?? MATERIAL_SELL_DEFAULT;
}
// 寶石 id 形如 "g.str.4"，尾數為品質 0..4。
export function jewelSellPrice(id) {
  const m = /\.([0-4])$/.exec(String(id));
  return [100, 250, 600, 1500, 4000][m ? Number(m[1]) : 1];
}
export function stackSellPrice(kind, id) {
  if (kind === "cards") return cardSellPrice(id);
  if (kind === "materials") return materialSellPrice(id);
  if (kind === "jewels") return jewelSellPrice(id);
  throw new MarketError(`未知物品種類 ${kind}`);
}

// ---- 買入目錄（只賣疊加物；名稱硬編，顯示時附 #id 核對） ----
// buyPrice 一律 > 對應賣價：卡片×2、材料×3~5、最低 60（比照收藏商店先例）。
function buyEntry(kind, id, name, mult, dailyLimit, stock) {
  const sell = stackSellPrice(kind, id);
  return {
    entryId: `${kind}:${id}`, kind, id, name,
    sellPrice: sell,
    buyPrice: Math.max(60, Math.round(sell * mult)),
    dailyLimit, stockMin: stock[0], stockMax: stock[1],
  };
}

export const BUY_CATALOG = [
  buyEntry("materials", 1010, "鋁 (Phracon)", 4, 20, [10, 20]),
  buyEntry("materials", 1011, "神之金屬 (Emveretarcon)", 4, 10, [5, 10]),
  buyEntry("materials", 984, "神之金屬原石 (Oridecon)", 3, 5, [2, 5]),
  buyEntry("materials", 985, "鋁原石 (Elunium)", 3, 5, [2, 5]),
  buyEntry("materials", 715, "黃色寶石", 5, 10, [5, 10]),
  buyEntry("materials", 717, "藍色寶石", 5, 10, [5, 10]),
  buyEntry("cards", 4001, "波利卡", 2, 2, [1, 2]),
  buyEntry("cards", 4002, "綠棉蟲卡", 2, 2, [1, 2]),
  buyEntry("cards", 4003, "蟲蛹卡", 2, 2, [1, 2]),
  buyEntry("cards", 4004, "波波利卡", 2, 2, [1, 2]),
  buyEntry("cards", 4006, "瘋兔卡", 2, 2, [1, 2]),
  buyEntry("cards", 4008, "蒼蠅卡", 2, 2, [1, 2]),
  buyEntry("jewels", "g.str.2", "力量寶石 III", 3, 1, [1, 1]),
  buyEntry("jewels", "o.critDmg.2", "暴擊傷害寶石 III", 3, 1, [1, 1]),
  buyEntry("jewels", "r.basic-mage.2", "基礎法師寶石 III", 3, 1, [1, 1]),
];

// ---- 每日輪替庫存（日期種子，同一天結果固定） ----
function seedHash(text) {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export function todayKey(date = new Date()) {
  const p = n => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${p(date.getMonth() + 1)}-${p(date.getDate())}`;
}

// 回傳 Map entryId -> 今日庫存。材料每日都有；卡片每日輪替 3 張；寶石每日輪替 1 顆。
export function dailyStock(dateKey) {
  const stock = new Map();
  const byKind = kind => BUY_CATALOG.filter(e => e.kind === kind);
  const rotate = (entries, count) => [...entries]
    .sort((a, b) => seedHash(`${dateKey}|${a.entryId}`) - seedHash(`${dateKey}|${b.entryId}`))
    .slice(0, count);
  const offered = new Set([
    ...byKind("materials"),
    ...rotate(byKind("cards"), 3),
    ...rotate(byKind("jewels"), 1),
  ].map(e => e.entryId));
  for (const entry of BUY_CATALOG) {
    if (!offered.has(entry.entryId)) { stock.set(entry.entryId, 0); continue; }
    const span = entry.stockMax - entry.stockMin + 1;
    stock.set(entry.entryId, entry.stockMin + (seedHash(`${dateKey}#${entry.entryId}`) % span));
  }
  return stock;
}

export function normalizeMarketState(state, dateKey) {
  if (!isRecord(state) || state.date !== dateKey || !isRecord(state.bought)) {
    return { date: dateKey, bought: {} };
  }
  const bought = {};
  for (const [k, v] of Object.entries(state.bought)) {
    if (isFinite(v) && v > 0) bought[k] = Math.trunc(v);
  }
  return { date: dateKey, bought };
}

// ---- 交易 ----
export function sellableGear(account, characters) {
  const acc = normalize(account);
  const equipped = equippedUids(characters);
  return acc.inventory
    .filter(g => !equipped.has(g.uid))
    .map(g => ({ gear: g, price: gearSellPrice(g) }))
    .sort((a, b) => b.price - a.price);
}

export function applySellGear(account, characters, uid) {
  const acc = normalize(account);
  if (equippedUids(characters).has(uid)) {
    throw new MarketError("這件裝備正穿在角色身上，不能賣");
  }
  const index = acc.inventory.findIndex(g => g.uid === uid);
  if (index < 0) throw new MarketError("裝備已不在倉庫，交易中止");
  const [gear] = acc.inventory.splice(index, 1);
  const price = gearSellPrice(gear);
  const returnedCards = [];
  for (const cardId of gear.cards ?? []) {
    if (cardId === null || cardId === undefined) continue;
    acc.cards[cardId] = (acc.cards[cardId] ?? 0) + 1;
    returnedCards.push(cardId);
  }
  acc.kafra += price;
  return { account: acc, price, returnedCards, gear };
}

export function applySellStack(account, kind, id, qty) {
  if (kind !== "cards" && kind !== "materials") throw new MarketError("此種類不能賣出");
  const acc = normalize(account);
  const count = clampInt(qty, 0, Number.MAX_SAFE_INTEGER);
  if (count <= 0) throw new MarketError("數量必須大於 0");
  const owned = acc[kind][id] ?? 0;
  if (!isFinite(owned) || owned < count) throw new MarketError("持有數量不足，交易中止");
  const price = stackSellPrice(kind, id) * count;
  if (owned === count) delete acc[kind][id];
  else acc[kind][id] = owned - count;
  acc.kafra += price;
  return { account: acc, price };
}

export function applyBuy(account, marketState, entryId, qty, dateKey) {
  const entry = BUY_CATALOG.find(e => e.entryId === entryId);
  if (!entry) throw new MarketError("目錄中沒有這項商品");
  const acc = normalize(account);
  const state = normalizeMarketState(marketState, dateKey);
  const count = clampInt(qty, 0, Number.MAX_SAFE_INTEGER);
  if (count <= 0) throw new MarketError("數量必須大於 0");
  const boughtToday = state.bought[entryId] ?? 0;
  const stockLeft = (dailyStock(dateKey).get(entryId) ?? 0) - boughtToday;
  if (stockLeft <= 0) throw new MarketError("今日庫存已售完或今日未販售");
  if (count > stockLeft) throw new MarketError(`今日庫存只剩 ${stockLeft} 個`);
  if (boughtToday + count > entry.dailyLimit) {
    throw new MarketError(`每日限購 ${entry.dailyLimit} 個，今日已買 ${boughtToday} 個`);
  }
  const cost = entry.buyPrice * count;
  if (acc.kafra < cost) throw new MarketError(`卡普拉點數不足（需要 ${cost}，持有 ${acc.kafra}）`);
  acc.kafra -= cost;
  acc[entry.kind][entry.id] = (acc[entry.kind][entry.id] ?? 0) + count;
  state.bought[entryId] = boughtToday + count;
  return { account: acc, marketState: state, cost, entry };
}

// ---- 玩家交易所（第二階段）----
// 部署 Cloudflare Worker 後，把 workers.dev 網址填進來（不要尾斜線）。
// 未填時玩家交易所分頁顯示「尚未開通」。也可由 localStorage
// "ro-survivors.market.api.v1" 覆寫（測試用）。
export const PLAYER_API_BASE = "https://ro-player-market.ya19900826.workers.dev";
export const TOKEN_KEY = "ro-survivors.market.token.v1";
export const APPLIED_RECEIPTS_KEY = "ro-survivors.market.applied.v1";
export const API_OVERRIDE_KEY = "ro-survivors.market.api.v1";
export const PLAYER_FEE_RATE = 0.05;

export function playerApiBase(storage) {
  const override = storage?.getItem?.(API_OVERRIDE_KEY);
  const base = (override || PLAYER_API_BASE || "").trim().replace(/\/+$/, "");
  return /^https:\/\/[^\s]+$/.test(base) || /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(base)
    ? base : "";
}

export function generateToken(randomBytes) {
  const bytes = randomBytes ?? crypto.getRandomValues(new Uint8Array(32));
  return [...bytes].map(b => b.toString(16).padStart(2, "0")).join("");
}
export function validPlayerToken(token) {
  return typeof token === "string" && /^[A-Za-z0-9_-]{32,128}$/.test(token.trim());
}
export function validNickname(name) {
  return typeof name === "string" && /^[\p{L}\p{N} _-]{2,16}$/u.test(name.trim());
}
export function sellerGets(price) {
  return Math.floor(price * (1 - PLAYER_FEE_RATE));
}

// 存入：後端登記成功後才呼叫，扣本機倉庫（重讀驗證由呼叫端做）。
export function applyDepositGear(account, characters, uid) {
  const acc = normalize(account);
  if (equippedUids(characters).has(uid)) {
    throw new MarketError("這件裝備正穿在角色身上，不能存入");
  }
  const index = acc.inventory.findIndex(g => g.uid === uid);
  if (index < 0) throw new MarketError("裝備已不在倉庫，存入中止（後端託管仍在，請聯絡管理員處理）");
  const [gear] = acc.inventory.splice(index, 1);
  return { account: acc, gear };
}
export function applyDepositStack(account, kind, id, qty) {
  if (!["cards", "materials", "jewels"].includes(kind)) throw new MarketError("此種類不能存入");
  const acc = normalize(account);
  const count = clampInt(qty, 0, 999);
  if (count <= 0) throw new MarketError("數量必須大於 0");
  const owned = acc[kind][id] ?? 0;
  if (!isFinite(owned) || owned < count) throw new MarketError("持有數量不足，存入中止");
  if (owned === count) delete acc[kind][id];
  else acc[kind][id] = owned - count;
  return { account: acc };
}
export function applyDepositKafra(account, amount) {
  const acc = normalize(account);
  const value = clampInt(amount, 0, 1_000_000);
  if (value <= 0) throw new MarketError("金額必須大於 0");
  if (acc.kafra < value) throw new MarketError(`卡普拉點數不足（需要 ${value}，持有 ${acc.kafra}）`);
  acc.kafra -= value;
  return { account: acc };
}

// 提領收據寫回本機。裝備 uid 已在倉庫就拒絕（防重複寫入）。
export function applyWithdrawPayload(account, payload) {
  const acc = normalize(account);
  if (!isRecord(payload)) throw new MarketError("提領收據資料異常");
  if (payload.type === "kafra") {
    const amount = clampInt(payload.amount, 0, 1_000_000);
    if (amount <= 0) throw new MarketError("提領金額異常");
    acc.kafra += amount;
    return { account: acc, summary: `提領 ${amount} 卡普拉點數回倉庫` };
  }
  if (payload.type === "gear") {
    if (!validGear(payload.gear)) throw new MarketError("提領裝備資料異常");
    if (acc.inventory.some(g => g.uid === payload.gear.uid)) {
      throw new MarketError("這件裝備已在倉庫，不重複寫入");
    }
    acc.inventory.push(payload.gear);
    return { account: acc, summary: `提領裝備 #${payload.gear.itemId} 回倉庫` };
  }
  if (payload.type === "stack") {
    if (!["cards", "materials", "jewels"].includes(payload.kind)) {
      throw new MarketError("提領種類異常");
    }
    const qty = clampInt(payload.qty, 0, 999);
    if (qty <= 0 || payload.itemId === undefined) throw new MarketError("提領數量異常");
    acc[payload.kind][payload.itemId] = (acc[payload.kind][payload.itemId] ?? 0) + qty;
    return { account: acc, summary: `提領 ${payload.kind} #${payload.itemId} ×${qty} 回倉庫` };
  }
  throw new MarketError("未知提領類型");
}
