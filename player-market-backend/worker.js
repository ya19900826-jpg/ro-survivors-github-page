// RO Survivors 玩家交易所後端（Cloudflare Workers + D1，單檔無依賴）
// 部署：Cloudflare 後台建 Worker 貼上本檔，綁定 D1 變數名 DB。
// 防複製定位：獨立帳本＋裝備 uid 全域登記（同一 uid 只能存入一次）。
// 限制：卡片/材料/寶石無 uid，只能靠每日存入上限緩解存檔還原複製；
// kafra 同理。本機存檔可改，這裡擋的是「同一件裝備進兩次」與帳本內重複花費。

const ALLOWED_ORIGINS = new Set([
  "https://ya19900826-jpg.github.io",
  "http://localhost:8000", "http://127.0.0.1:8000",
  "http://localhost:5173", "http://127.0.0.1:5173",
]);
const LIMITS = {
  priceMax: 10_000_000,
  qtyMax: 999,
  kafraTxMax: 1_000_000,
  stackDepositDaily: 200,       // 疊加物每日存入總量上限
  kafraDepositDaily: 1_000_000, // kafra 每日存入上限
  kafraWithdrawDaily: 1_000_000,
  feeRate: 0.05,
};
const KINDS = new Set(["gear", "cards", "materials", "jewels"]);

class ApiError extends Error {
  constructor(status, code, message) { super(message); this.status = status; this.code = code; }
}
const bad = (code, msg) => new ApiError(400, code, msg);

function corsHeaders(request) {
  const origin = request.headers.get("Origin") ?? "";
  const headers = { "Content-Type": "application/json; charset=utf-8", "Vary": "Origin" };
  if (ALLOWED_ORIGINS.has(origin)) {
    headers["Access-Control-Allow-Origin"] = origin;
    headers["Access-Control-Allow-Methods"] = "GET,POST,OPTIONS";
    headers["Access-Control-Allow-Headers"] = "Authorization,Content-Type";
    headers["Access-Control-Max-Age"] = "86400";
  }
  return headers;
}
const json = (request, status, data) =>
  new Response(JSON.stringify(data), { status, headers: corsHeaders(request) });

async function sha256Hex(text) {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, "0")).join("");
}
const uuid = () => crypto.randomUUID();
const now = () => Date.now();
const dayKey = () => new Date().toISOString().slice(0, 10);
const isRecord = v => v !== null && typeof v === "object" && !Array.isArray(v);
const isInt = v => Number.isInteger(v);

function validNickname(name) {
  return typeof name === "string" && /^[\p{L}\p{N} _-]{2,16}$/u.test(name.trim());
}
function validToken(token) {
  return typeof token === "string" && /^[A-Za-z0-9_-]{32,128}$/.test(token);
}

// 裝備白名單驗證：只留已知欄位，數值範圍檢查，拒絕異常值。
function sanitizeGear(gear) {
  if (!isRecord(gear)) throw bad("invalid_gear", "裝備資料異常");
  const { uid, itemId, quality, refine, tier, ilvl, cards, affixes, jewels, isNew } = gear;
  if (typeof uid !== "string" || uid.length < 1 || uid.length > 96) throw bad("invalid_gear", "裝備 uid 異常");
  if (!isInt(itemId) || itemId <= 0 || itemId > 999999) throw bad("invalid_gear", "裝備 itemId 異常");
  const range = (v, lo, hi, label) => {
    if (v === undefined) return undefined;
    if (!isInt(v) || v < lo || v > hi) throw bad("invalid_gear", `裝備 ${label} 異常`);
    return v;
  };
  if (!Array.isArray(cards) || cards.length > 8
      || !cards.every(c => c === null || (isInt(c) && c > 0 && c <= 999999))) {
    throw bad("invalid_gear", "裝備插卡資料異常");
  }
  let cleanAffixes;
  if (affixes !== undefined) {
    if (!Array.isArray(affixes) || affixes.length > 12) throw bad("invalid_gear", "裝備詞綴異常");
    cleanAffixes = affixes.map(a => {
      if (!isRecord(a) || typeof a.value !== "number" || !Number.isFinite(a.value)
          || Math.abs(a.value) > 100000) throw bad("invalid_gear", "裝備詞綴異常");
      const out = {};
      for (const [k, v] of Object.entries(a)) {
        if (k.length > 32) continue;
        if (typeof v === "string" && v.length <= 64) out[k] = v;
        else if (typeof v === "number" && Number.isFinite(v)) out[k] = v;
        else if (typeof v === "boolean") out[k] = v;
      }
      return out;
    });
  }
  let cleanJewels;
  if (jewels !== undefined) {
    if (!Array.isArray(jewels) || jewels.length > 8
        || !jewels.every(j => j === null || (typeof j === "string" && j.length <= 64))) {
      throw bad("invalid_gear", "裝備寶石資料異常");
    }
    cleanJewels = jewels;
  }
  const clean = {
    uid, itemId,
    quality: range(quality, 0, 5, "quality"),
    refine: range(refine, 0, 15, "refine"),
    tier: range(tier, 1, 4, "tier"),
    ilvl: range(ilvl, 0, 100, "ilvl"),
    cards,
  };
  if (cleanAffixes) clean.affixes = cleanAffixes;
  if (cleanJewels) clean.jewels = cleanJewels;
  if (isNew !== undefined) clean.isNew = Boolean(isNew);
  for (const k of Object.keys(clean)) if (clean[k] === undefined) delete clean[k];
  return clean;
}

function validStackId(kind, id) {
  if (kind === "jewels") return typeof id === "string" && /^[A-Za-z0-9._-]{1,64}$/.test(id);
  return (isInt(id) && id > 0 && id <= 999999)
    || (typeof id === "string" && /^\d{1,6}$/.test(id) && Number(id) > 0);
}
function checkQty(qty) {
  if (!isInt(qty) || qty <= 0 || qty > LIMITS.qtyMax) throw bad("invalid_qty", `數量須為 1–${LIMITS.qtyMax} 整數`);
  return qty;
}
function checkAmount(amount, label = "金額") {
  if (!isInt(amount) || amount <= 0 || amount > LIMITS.kafraTxMax) {
    throw bad("invalid_amount", `${label}須為 1–${LIMITS.kafraTxMax} 整數`);
  }
  return amount;
}

// 每日上限守衛 + 計數，塞進同一個 batch（守衛失敗整批回滾）。
function dailyLimitStmts(db, accountId, counter, amount, limit) {
  const day = dayKey();
  return [
    db.prepare(
      `INSERT INTO tx_guard(ok) SELECT CASE WHEN
         COALESCE((SELECT amount FROM daily_counters WHERE account_id=? AND day=? AND counter=?),0) + ? <= ?
       THEN 1 ELSE 0 END`).bind(accountId, day, counter, amount, limit),
    db.prepare(
      `INSERT INTO daily_counters(account_id,day,counter,amount) VALUES(?,?,?,?)
       ON CONFLICT(account_id,day,counter) DO UPDATE SET amount=amount+excluded.amount`)
      .bind(accountId, day, counter, amount),
  ];
}

async function authAccount(db, request) {
  const header = request.headers.get("Authorization") ?? "";
  const token = header.startsWith("Bearer ") ? header.slice(7) : "";
  if (!validToken(token)) throw new ApiError(401, "unauthorized", "缺少或格式錯誤的帳號 token");
  const hash = await sha256Hex(token);
  const account = await db.prepare("SELECT * FROM accounts WHERE token_hash=?").bind(hash).first();
  if (!account) throw new ApiError(401, "unknown_account", "帳號不存在，請先註冊");
  return account;
}

async function rateLimit(db, env, account) {
  const interval = Number(env.RATE_LIMIT_MS ?? 300);
  if (interval > 0 && now() - account.last_write_at < interval) {
    throw new ApiError(429, "rate_limited", "操作太快，請稍等一下再試");
  }
  await db.prepare("UPDATE accounts SET last_write_at=? WHERE id=?").bind(now(), account.id).run();
}

const publicAccount = a => ({
  id: a.id, nickname: a.nickname, balance: a.balance, pending: a.pending,
});
const publicEscrow = r => ({
  id: r.id, kind: r.kind, itemId: r.item_id, qty: r.qty,
  gear: r.gear_json ? JSON.parse(r.gear_json) : null, createdAt: r.created_at,
});
const publicListing = (r, sellerName) => ({
  id: r.id, sellerId: r.seller_id, sellerName: sellerName ?? r.seller_name ?? null,
  kind: r.kind, itemId: r.item_id, qty: r.qty,
  gear: r.gear_json ? JSON.parse(r.gear_json) : null,
  price: r.price, status: r.status, createdAt: r.created_at,
});

async function readBody(request) {
  try {
    const body = await request.json();
    if (!isRecord(body)) throw new Error("not object");
    return body;
  } catch { throw bad("invalid_json", "請求內容不是有效 JSON"); }
}

async function handle(request, env) {
  const db = env.DB;
  if (!db) throw new ApiError(500, "no_db", "後端未綁定 D1（變數名 DB）");
  const url = new URL(request.url);
  const path = url.pathname.replace(/\/+$/, "") || "/";
  const method = request.method;

  if (method === "GET" && path === "/api/health") {
    return json(request, 200, { ok: true, service: "ro-player-market" });
  }

  if (method === "POST" && path === "/api/register") {
    const body = await readBody(request);
    if (!validToken(body.token)) throw bad("invalid_token", "token 格式錯誤");
    const hash = await sha256Hex(body.token);
    let account = await db.prepare("SELECT * FROM accounts WHERE token_hash=?").bind(hash).first();
    if (!account) {
      const nickname = body.nickname === undefined ? "無名玩家" : body.nickname;
      if (!validNickname(nickname)) throw bad("invalid_nickname", "暱稱須為 2–16 字（中英數、空白、_、-）");
      const id = uuid();
      await db.prepare(
        "INSERT INTO accounts(id,token_hash,nickname,balance,pending,last_write_at,created_at) VALUES(?,?,?,0,0,0,?)")
        .bind(id, hash, nickname.trim(), now()).run();
      account = await db.prepare("SELECT * FROM accounts WHERE id=?").bind(id).first();
    }
    return json(request, 200, { account: publicAccount(account) });
  }

  // 以下都需要登入
  const account = await authAccount(db, request);
  const write = async () => rateLimit(db, env, account);

  if (method === "GET" && path === "/api/me") {
    return json(request, 200, { account: publicAccount(account) });
  }
  if (method === "POST" && path === "/api/nickname") {
    const body = await readBody(request);
    if (!validNickname(body.nickname)) throw bad("invalid_nickname", "暱稱須為 2–16 字（中英數、空白、_、-）");
    await write();
    await db.prepare("UPDATE accounts SET nickname=? WHERE id=?").bind(body.nickname.trim(), account.id).run();
    return json(request, 200, { account: { ...publicAccount(account), nickname: body.nickname.trim() } });
  }
  if (method === "GET" && path === "/api/escrow") {
    const { results } = await db.prepare(
      "SELECT * FROM escrow WHERE account_id=? ORDER BY created_at").bind(account.id).all();
    return json(request, 200, { escrow: results.map(publicEscrow) });
  }

  // ---- 存入（後端先登記成功，前端才扣本機倉庫）----
  if (method === "POST" && path === "/api/deposit/gear") {
    const body = await readBody(request);
    const gear = sanitizeGear(body.gear);
    await write();
    const escrowId = uuid();
    try {
      await db.batch([
        db.prepare("INSERT INTO gear_registry(uid,first_account,created_at) VALUES(?,?,?)")
          .bind(gear.uid, account.id, now()),
        db.prepare(
          "INSERT INTO escrow(id,account_id,kind,item_id,qty,gear_json,gear_uid,created_at) VALUES(?,?,'gear',?,1,?,?,?)")
          .bind(escrowId, account.id, String(gear.itemId), JSON.stringify(gear), gear.uid, now()),
      ]);
    } catch (error) {
      if (/unique|constraint/i.test(String(error.message))) {
        throw new ApiError(409, "gear_already_registered",
          "這件裝備已登記過交易所（同一件只能存入一次，防複製），拒絕存入");
      }
      throw error;
    }
    return json(request, 200, { escrowId, gearUid: gear.uid });
  }
  if (method === "POST" && path === "/api/deposit/stack") {
    const body = await readBody(request);
    if (!KINDS.has(body.kind) || body.kind === "gear") throw bad("invalid_kind", "種類錯誤");
    if (!validStackId(body.kind, body.id)) throw bad("invalid_item", "物品 id 異常");
    const qty = checkQty(body.qty);
    await write();
    const itemId = String(body.id);
    const existing = await db.prepare(
      "SELECT * FROM escrow WHERE account_id=? AND kind=? AND item_id=? AND gear_uid IS NULL")
      .bind(account.id, body.kind, itemId).first();
    const stmts = dailyLimitStmts(db, account.id, "stack_deposit", qty, LIMITS.stackDepositDaily);
    if (existing) {
      stmts.push(db.prepare("UPDATE escrow SET qty=qty+? WHERE id=?").bind(qty, existing.id));
    } else {
      stmts.push(db.prepare(
        "INSERT INTO escrow(id,account_id,kind,item_id,qty,gear_json,gear_uid,created_at) VALUES(?,?,?,?,?,NULL,NULL,?)")
        .bind(uuid(), account.id, body.kind, itemId, qty, now()));
    }
    try { await db.batch(stmts); }
    catch (error) {
      if (/constraint|check/i.test(String(error.message))) {
        throw new ApiError(429, "daily_limit", `疊加物每日存入上限 ${LIMITS.stackDepositDaily} 個，已達上限`);
      }
      throw error;
    }
    return json(request, 200, { kind: body.kind, itemId, qty });
  }
  if (method === "POST" && path === "/api/deposit/kafra") {
    const body = await readBody(request);
    const amount = checkAmount(body.amount, "存入金額");
    await write();
    try {
      await db.batch([
        ...dailyLimitStmts(db, account.id, "kafra_deposit", amount, LIMITS.kafraDepositDaily),
        db.prepare("UPDATE accounts SET balance=balance+? WHERE id=?").bind(amount, account.id),
      ]);
    } catch (error) {
      if (/constraint|check/i.test(String(error.message))) {
        throw new ApiError(429, "daily_limit", `kafra 每日存入上限 ${LIMITS.kafraDepositDaily}，已達上限`);
      }
      throw error;
    }
    const fresh = await db.prepare("SELECT * FROM accounts WHERE id=?").bind(account.id).first();
    return json(request, 200, { account: publicAccount(fresh) });
  }

  // ---- 提領（後端先扣帳本並發一次性收據，前端寫回本機後 confirm）----
  if (method === "POST" && path === "/api/withdraw") {
    const body = await readBody(request);
    await write();
    const receiptId = uuid();
    let payload;
    if (body.type === "kafra") {
      const amount = checkAmount(body.amount, "提領金額");
      payload = { type: "kafra", amount };
      try {
        await db.batch([
          db.prepare(`INSERT INTO tx_guard(ok) SELECT CASE WHEN
            (SELECT balance FROM accounts WHERE id=?) >= ? THEN 1 ELSE 0 END`)
            .bind(account.id, amount),
          ...dailyLimitStmts(db, account.id, "kafra_withdraw", amount, LIMITS.kafraWithdrawDaily),
          db.prepare("UPDATE accounts SET balance=balance-? WHERE id=?").bind(amount, account.id),
          db.prepare("INSERT INTO withdrawals(id,account_id,payload_json,status,created_at) VALUES(?,?,?,'pending',?)")
            .bind(receiptId, account.id, JSON.stringify(payload), now()),
        ]);
      } catch (error) {
        if (/constraint|check/i.test(String(error.message))) {
          throw new ApiError(409, "insufficient_or_limit", "帳本餘額不足或已達每日提領上限");
        }
        throw error;
      }
    } else if (body.type === "escrow") {
      if (typeof body.escrowId !== "string") throw bad("invalid_escrow", "缺少託管編號");
      const row = await db.prepare("SELECT * FROM escrow WHERE id=? AND account_id=?")
        .bind(body.escrowId, account.id).first();
      if (!row) throw new ApiError(404, "escrow_not_found", "託管物品不存在");
      const qty = body.qty === undefined ? row.qty : checkQty(body.qty);
      if (qty > row.qty) throw bad("invalid_qty", "提領數量超過託管數量");
      payload = row.kind === "gear"
        ? { type: "gear", gear: JSON.parse(row.gear_json) }
        : { type: "stack", kind: row.kind, itemId: row.item_id, qty };
      const stmts = [
        db.prepare(`INSERT INTO tx_guard(ok) SELECT CASE WHEN EXISTS
          (SELECT 1 FROM escrow WHERE id=? AND account_id=? AND qty>=?) THEN 1 ELSE 0 END`)
          .bind(row.id, account.id, qty),
      ];
      if (qty === row.qty) stmts.push(db.prepare("DELETE FROM escrow WHERE id=?").bind(row.id));
      else stmts.push(db.prepare("UPDATE escrow SET qty=qty-? WHERE id=?").bind(qty, row.id));
      stmts.push(db.prepare(
        "INSERT INTO withdrawals(id,account_id,payload_json,status,created_at) VALUES(?,?,?,'pending',?)")
        .bind(receiptId, account.id, JSON.stringify(payload), now()));
      try { await db.batch(stmts); }
      catch (error) {
        if (/constraint|check/i.test(String(error.message))) {
          throw new ApiError(409, "escrow_changed", "託管物品狀態已改變，請重新整理");
        }
        throw error;
      }
    } else {
      throw bad("invalid_type", "提領類型錯誤");
    }
    return json(request, 200, { receiptId, payload });
  }
  if (method === "GET" && path === "/api/withdraw/pending") {
    const { results } = await db.prepare(
      "SELECT * FROM withdrawals WHERE account_id=? AND status='pending' ORDER BY created_at")
      .bind(account.id).all();
    return json(request, 200, {
      receipts: results.map(r => ({ receiptId: r.id, payload: JSON.parse(r.payload_json) })),
    });
  }
  if (method === "POST" && path === "/api/withdraw/confirm") {
    const body = await readBody(request);
    if (typeof body.receiptId !== "string") throw bad("invalid_receipt", "缺少收據編號");
    await write();
    const result = await db.prepare(
      "UPDATE withdrawals SET status='confirmed', confirmed_at=? WHERE id=? AND account_id=? AND status='pending'")
      .bind(now(), body.receiptId, account.id).run();
    const changes = result.meta?.changes ?? result.changes ?? 0;
    if (!changes) {
      const existing = await db.prepare("SELECT * FROM withdrawals WHERE id=? AND account_id=?")
        .bind(body.receiptId, account.id).first();
      if (!existing) throw new ApiError(404, "receipt_not_found", "收據不存在");
      return json(request, 200, { confirmed: true, alreadyConfirmed: true });
    }
    return json(request, 200, { confirmed: true, alreadyConfirmed: false });
  }

  // ---- 上架 / 瀏覽 / 購買 / 下架 / 領款 ----
  if (method === "GET" && path === "/api/listings") {
    const kind = url.searchParams.get("kind") ?? "";
    const q = (url.searchParams.get("q") ?? "").trim().slice(0, 32);
    const sort = url.searchParams.get("sort") ?? "new";
    const page = Math.max(1, Math.min(1000, Math.trunc(Number(url.searchParams.get("page")) || 1)));
    const pageSize = 30;
    const where = ["l.status='active'"];
    const binds = [];
    if (KINDS.has(kind)) { where.push("l.kind=?"); binds.push(kind); }
    if (q) { where.push("l.item_id LIKE ?"); binds.push(`%${q}%`); }
    const order = sort === "price_asc" ? "l.price ASC, l.created_at DESC"
      : sort === "price_desc" ? "l.price DESC, l.created_at DESC"
      : "l.created_at DESC";
    const { results } = await db.prepare(
      `SELECT l.*, a.nickname AS seller_name FROM listings l
       JOIN accounts a ON a.id=l.seller_id
       WHERE ${where.join(" AND ")} ORDER BY ${order} LIMIT ? OFFSET ?`)
      .bind(...binds, pageSize, (page - 1) * pageSize).all();
    return json(request, 200, { listings: results.map(r => publicListing(r)), page, pageSize });
  }
  if (method === "GET" && path === "/api/my/listings") {
    const { results } = await db.prepare(
      "SELECT * FROM listings WHERE seller_id=? AND status='active' ORDER BY created_at DESC")
      .bind(account.id).all();
    return json(request, 200, { listings: results.map(r => publicListing(r, account.nickname)) });
  }
  if (method === "POST" && path === "/api/listings") {
    const body = await readBody(request);
    if (typeof body.escrowId !== "string") throw bad("invalid_escrow", "缺少託管編號");
    if (!isInt(body.price) || body.price <= 0 || body.price > LIMITS.priceMax) {
      throw bad("invalid_price", `價格須為 1–${LIMITS.priceMax} 整數`);
    }
    const row = await db.prepare("SELECT * FROM escrow WHERE id=? AND account_id=?")
      .bind(body.escrowId, account.id).first();
    if (!row) throw new ApiError(404, "escrow_not_found", "託管物品不存在");
    const qty = body.qty === undefined ? row.qty : checkQty(body.qty);
    if (qty > row.qty) throw bad("invalid_qty", "上架數量超過託管數量");
    if (row.kind === "gear" && qty !== 1) throw bad("invalid_qty", "裝備一次上架一件");
    await write();
    const listingId = uuid();
    const stmts = [
      db.prepare(`INSERT INTO tx_guard(ok) SELECT CASE WHEN EXISTS
        (SELECT 1 FROM escrow WHERE id=? AND account_id=? AND qty>=?) THEN 1 ELSE 0 END`)
        .bind(row.id, account.id, qty),
    ];
    if (qty === row.qty) stmts.push(db.prepare("DELETE FROM escrow WHERE id=?").bind(row.id));
    else stmts.push(db.prepare("UPDATE escrow SET qty=qty-? WHERE id=?").bind(qty, row.id));
    stmts.push(db.prepare(
      `INSERT INTO listings(id,seller_id,kind,item_id,qty,gear_json,gear_uid,price,status,created_at)
       VALUES(?,?,?,?,?,?,?,?, 'active', ?)`)
      .bind(listingId, account.id, row.kind, row.item_id, qty,
        row.gear_json, row.gear_uid, body.price, now()));
    try { await db.batch(stmts); }
    catch (error) {
      if (/constraint|check/i.test(String(error.message))) {
        throw new ApiError(409, "escrow_changed", "託管物品狀態已改變，請重新整理");
      }
      throw error;
    }
    return json(request, 200, { listingId });
  }

  const listingAction = /^\/api\/listings\/([^/]+)\/(buy|cancel)$/.exec(path);
  if (method === "POST" && listingAction) {
    const [, listingId, action] = listingAction;
    const listing = await db.prepare("SELECT * FROM listings WHERE id=?").bind(listingId).first();
    if (!listing) throw new ApiError(404, "listing_not_found", "上架物品不存在");
    await write();
    if (action === "cancel") {
      if (listing.seller_id !== account.id) throw new ApiError(403, "not_seller", "只能下架自己的物品");
      if (listing.status !== "active") throw new ApiError(409, "not_active", "此上架已結束");
      const escrowId = uuid();
      try {
        await db.batch([
          db.prepare(`INSERT INTO tx_guard(ok) SELECT CASE WHEN EXISTS
            (SELECT 1 FROM listings WHERE id=? AND seller_id=? AND status='active') THEN 1 ELSE 0 END`)
            .bind(listingId, account.id),
          db.prepare("UPDATE listings SET status='cancelled' WHERE id=?").bind(listingId),
          db.prepare(
            "INSERT INTO escrow(id,account_id,kind,item_id,qty,gear_json,gear_uid,created_at) VALUES(?,?,?,?,?,?,?,?)")
            .bind(escrowId, account.id, listing.kind, listing.item_id, listing.qty,
              listing.gear_json, listing.gear_uid, now()),
        ]);
      } catch (error) {
        if (/constraint|check/i.test(String(error.message))) {
          throw new ApiError(409, "not_active", "此上架已結束，請重新整理");
        }
        throw error;
      }
      return json(request, 200, { cancelled: true, escrowId });
    }
    // buy：原子交易。守衛先查（餘額足夠、仍在架、非自己賣的），
    // 任一更新失敗或守衛不過，整批回滾。手續費 5% 燃燒。
    if (listing.seller_id === account.id) throw bad("own_listing", "不能買自己上架的物品");
    if (listing.status !== "active") throw new ApiError(409, "not_active", "此物品已售出或下架");
    if (account.balance < listing.price) {
      throw new ApiError(409, "insufficient_balance",
        `帳本餘額不足（需要 ${listing.price}，餘額 ${account.balance}），請先存入 kafra`);
    }
    const sellerGets = Math.floor(listing.price * (1 - LIMITS.feeRate));
    const fee = listing.price - sellerGets;
    const escrowId = uuid();
    try {
      await db.batch([
        db.prepare(`INSERT INTO tx_guard(ok) SELECT CASE WHEN
          EXISTS (SELECT 1 FROM listings WHERE id=? AND status='active' AND seller_id<>?)
          AND (SELECT balance FROM accounts WHERE id=?) >= ?
          THEN 1 ELSE 0 END`)
          .bind(listingId, account.id, account.id, listing.price),
        db.prepare("UPDATE accounts SET balance=balance-? WHERE id=?")
          .bind(listing.price, account.id),
        db.prepare("UPDATE listings SET status='sold', buyer_id=?, sold_at=? WHERE id=?")
          .bind(account.id, now(), listingId),
        db.prepare(
          "INSERT INTO escrow(id,account_id,kind,item_id,qty,gear_json,gear_uid,created_at) VALUES(?,?,?,?,?,?,?,?)")
          .bind(escrowId, account.id, listing.kind, listing.item_id, listing.qty,
            listing.gear_json, listing.gear_uid, now()),
        db.prepare("UPDATE accounts SET pending=pending+? WHERE id=?")
          .bind(sellerGets, listing.seller_id),
      ]);
    } catch (error) {
      if (/constraint|check/i.test(String(error.message))) {
        throw new ApiError(409, "buy_conflict", "購買失敗：物品狀態或餘額已改變，請重新整理再試");
      }
      throw error;
    }
    const fresh = await db.prepare("SELECT * FROM accounts WHERE id=?").bind(account.id).first();
    return json(request, 200, {
      bought: true, escrowId, price: listing.price, fee, sellerGets,
      account: publicAccount(fresh),
    });
  }

  if (method === "POST" && path === "/api/claim") {
    await write();
    const amount = account.pending;
    if (amount <= 0) return json(request, 200, { claimed: 0, account: publicAccount(account) });
    try {
      await db.batch([
        db.prepare(`INSERT INTO tx_guard(ok) SELECT CASE WHEN
          (SELECT pending FROM accounts WHERE id=?) = ? THEN 1 ELSE 0 END`)
          .bind(account.id, amount),
        db.prepare("UPDATE accounts SET balance=balance+pending, pending=0 WHERE id=?")
          .bind(account.id),
      ]);
    } catch (error) {
      if (/constraint|check/i.test(String(error.message))) {
        throw new ApiError(409, "claim_conflict", "領款狀態已改變，請重新整理再試");
      }
      throw error;
    }
    const fresh = await db.prepare("SELECT * FROM accounts WHERE id=?").bind(account.id).first();
    return json(request, 200, { claimed: amount, account: publicAccount(fresh) });
  }

  throw new ApiError(404, "not_found", "找不到這個 API 路徑");
}

export default {
  async fetch(request, env) {
    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: corsHeaders(request) });
    }
    try {
      return await handle(request, env);
    } catch (error) {
      if (error instanceof ApiError) {
        return json(request, error.status, { error: error.code, message: error.message });
      }
      return json(request, 500, { error: "internal", message: "後端發生錯誤，請稍後再試" });
    }
  },
};
