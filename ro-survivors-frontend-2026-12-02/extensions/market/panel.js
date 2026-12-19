// NPC 交易所面板。只用固定 markup + textContent，存檔資料不進 innerHTML。
import {
  ACCOUNT_KEY, CHARACTERS_KEY, MARKET_KEY, BACKUP_KEY,
  BUY_CATALOG, MarketError, dailyStock, todayKey, normalizeMarketState,
  sellableGear, stackSellPrice, applySellGear, applySellStack, applyBuy,
  playerApiBase, generateToken, validPlayerToken, validNickname, sellerGets,
  applyDepositGear, applyDepositStack, applyDepositKafra, applyWithdrawPayload,
  TOKEN_KEY, APPLIED_RECEIPTS_KEY, GEAR_CATEGORIES, gearCategory, gearCategoryName,
} from "./logic.js";

const QUALITY_NAMES = ["普通", "優良", "稀有", "史詩", "傳說", "神話"];
const fmt = n => Math.trunc(n).toLocaleString("zh-Hant");
const iconUrl = (dir, id) => new URL(`../../assets/${dir}/${id}.png`, import.meta.url).href;

export function createPanel() {
  const css = document.createElement("link");
  css.rel = "stylesheet";
  css.href = new URL("./market.css", import.meta.url).href;
  document.head.append(css);

  const dialog = document.createElement("dialog");
  dialog.id = "ro-market";
  dialog.lang = "zh-Hant";
  dialog.setAttribute("aria-labelledby", "market-title");
  dialog.innerHTML = [
    '<header class="market-head"><strong id="market-title">交易所</strong>',
    '<span id="market-kafra"></span>',
    '<button type="button" id="market-close" aria-label="關閉">×</button></header>',
    '<div class="market-tabs" role="tablist">',
    '<button type="button" id="market-tab-sell" role="tab">賣出</button>',
    '<button type="button" id="market-tab-buy" role="tab">買入</button>',
    '<button type="button" id="market-tab-player" role="tab">玩家交易所</button></div>',
    '<p id="market-status" role="status"></p>',
    '<div id="market-list"></div>',
    '<div id="market-confirm" hidden>',
    '<p id="market-confirm-text"></p>',
    '<label id="market-qty-row">數量 <input id="market-qty" type="number" min="1" step="1" value="1"></label>',
    '<div class="market-actions">',
    '<button type="button" id="market-cancel">取消</button>',
    '<button type="button" id="market-ok" class="market-primary">確認交易</button>',
    "</div></div>",
    '<p class="market-note">貨幣為卡普拉點數。交易寫入本機倉庫存檔；關閉面板後會重新整理頁面，讓遊戲讀到最新倉庫。</p>',
  ].join("");
  document.body.append(dialog);
  const get = id => dialog.querySelector("#market-" + id);

  let tab = "sell";
  let busy = false;       // 連點防護：交易進行中鎖定
  let dirty = false;      // 本次開啟有完成交易 -> 關閉時重整
  let pending = null;     // {describe(qty), run(qty), maxQty}

  const status = text => { get("status").textContent = text; };

  // 篩選狀態（切分頁保留）
  const sellFilter = { cat: "all", quality: "all" };
  let buyFilter = "all";
  let playerCat = "all"; // 玩家交易所裝備分類（all = 不篩）

  function chipRow(list, options, current, onPick) {
    const el = document.createElement("div");
    el.className = "market-chips";
    el.setAttribute("role", "group");
    for (const opt of options) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "market-chip";
      btn.textContent = opt.count === undefined ? opt.name : `${opt.name} ${opt.count}`;
      btn.setAttribute("aria-pressed", String(current === opt.id));
      if (current === opt.id) btn.classList.add("active");
      btn.onclick = () => { onPick(opt.id); render(); };
      el.append(btn);
    }
    list.append(el);
    return el;
  }

  function readJson(key) {
    const raw = localStorage.getItem(key);
    if (raw === null) return { raw: null, value: null };
    try { return { raw, value: JSON.parse(raw) }; }
    catch { throw new MarketError("存檔不是有效 JSON，已中止交易"); }
  }
  function readSave() {
    const account = readJson(ACCOUNT_KEY);
    if (account.value === null) throw new MarketError("尚無倉庫存檔，請先建立角色進入遊戲後再來");
    const characters = readJson(CHARACTERS_KEY);
    return { accountRaw: account.raw, account: account.value, characters: characters.value ?? [] };
  }

  // 第一次交易前快照原始倉庫字串到獨立 key（只存第一次，不覆蓋）。
  function ensureBackup(accountRaw) {
    if (localStorage.getItem(BACKUP_KEY) !== null) return;
    localStorage.setItem(BACKUP_KEY, JSON.stringify({
      savedAt: new Date().toISOString(), accountKey: ACCOUNT_KEY, account: accountRaw,
    }));
  }

  // 單次寫回 account；買入另寫 market state，失敗時回復 account 原始字串。
  function commit(accountRaw, nextAccount, nextMarketState) {
    ensureBackup(accountRaw);
    localStorage.setItem(ACCOUNT_KEY, JSON.stringify(nextAccount));
    if (nextMarketState) {
      try {
        localStorage.setItem(MARKET_KEY, JSON.stringify(nextMarketState));
      } catch (error) {
        try { localStorage.setItem(ACCOUNT_KEY, accountRaw); } catch { /* 回復失敗只能往上報 */ }
        throw error;
      }
    }
    dirty = true;
  }

  function row({ icon, title, detail, priceText, buttonText, onClick }) {
    const el = document.createElement("div");
    el.className = "market-row";
    if (icon) {
      const img = document.createElement("img");
      img.src = icon; img.alt = ""; img.width = 32; img.height = 32; img.loading = "lazy";
      img.onerror = () => img.remove();
      el.append(img);
    }
    const main = document.createElement("div");
    main.className = "market-row-main";
    const t = document.createElement("strong"); t.textContent = title;
    const d = document.createElement("small"); d.textContent = detail;
    main.append(t, d);
    const price = document.createElement("span");
    price.className = "market-price"; price.textContent = priceText;
    const btn = document.createElement("button");
    btn.type = "button"; btn.textContent = buttonText;
    btn.disabled = busy;
    btn.onclick = onClick;
    el.append(main, price, btn);
    return el;
  }

  function askConfirm({ text, maxQty = 1, run }) {
    pending = { run, maxQty };
    get("confirm-text").textContent = text;
    const qty = get("qty");
    qty.value = "1"; qty.max = String(maxQty);
    get("qty-row").hidden = maxQty <= 1;
    get("confirm").hidden = false;
    get("ok").focus();
  }
  function closeConfirm() { pending = null; get("confirm").hidden = true; }

  function execute(run) {
    if (busy) return;
    busy = true;
    try {
      const message = run();
      status(message);
    } catch (error) {
      status(error instanceof MarketError ? error.message : `交易失敗：${error.message}`);
    } finally {
      busy = false;
      closeConfirm();
      render();
    }
  }

  function renderSell(list, account, characters) {
    const gearRows = sellableGear(account, characters);
    const stackKinds = ["cards", "materials"].filter(kind =>
      Object.values(account[kind] ?? {}).some(count => count > 0));
    const catCounts = new Map();
    for (const { gear } of gearRows) {
      const cat = gearCategory(gear.itemId);
      catCounts.set(cat, (catCounts.get(cat) ?? 0) + 1);
    }
    chipRow(list, [
      { id: "all", name: "全部" },
      ...GEAR_CATEGORIES.filter(c => catCounts.has(c.id))
        .map(c => ({ id: c.id, name: c.name, count: catCounts.get(c.id) })),
      ...stackKinds.map(kind => ({ id: kind, name: kind === "cards" ? "卡片" : "材料" })),
    ], sellFilter.cat, id => { sellFilter.cat = id; });
    const gearCatActive = sellFilter.cat === "all"
      || GEAR_CATEGORIES.some(c => c.id === sellFilter.cat);
    if (gearCatActive && gearRows.length) {
      const qualities = [...new Set(gearRows.map(({ gear }) =>
        Math.min(5, Math.max(0, Math.trunc(gear.quality ?? 0)))))].sort();
      chipRow(list, [
        { id: "all", name: "全部品質" },
        ...qualities.map(q => ({ id: String(q), name: QUALITY_NAMES[q] })),
      ], sellFilter.quality, id => { sellFilter.quality = id; });
    }
    const filteredGear = gearRows.filter(({ gear }) =>
      (sellFilter.cat === "all" || gearCategory(gear.itemId) === sellFilter.cat)
      && (sellFilter.quality === "all"
        || Math.min(5, Math.max(0, Math.trunc(gear.quality ?? 0))) === Number(sellFilter.quality)));
    const shown = gearCatActive ? filteredGear.slice(0, 200) : [];
    for (const { gear, price } of shown) {
      const sockets = (gear.cards ?? []).filter(c => c !== null && c !== undefined);
      const detail = [
        QUALITY_NAMES[Math.min(5, Math.max(0, Math.trunc(gear.quality ?? 0)))] ?? "",
        `T${gear.tier ?? 1}`,
        gear.refine ? `+${gear.refine}` : "",
        gear.ilvl ? `ilvl ${gear.ilvl}` : "",
        gear.affixes?.length ? `詞綴 ${gear.affixes.length}` : "",
        sockets.length ? `插卡 ${sockets.length}（賣出退回）` : "",
      ].filter(Boolean).join(" · ");
      list.append(row({
        icon: iconUrl("items", gear.itemId),
        title: `${gearCategoryName(gearCategory(gear.itemId))} #${gear.itemId}`,
        detail,
        priceText: `${fmt(price)} 點`,
        buttonText: "賣出",
        onClick: () => askConfirm({
          text: `賣出${gearCategoryName(gearCategory(gear.itemId))} #${gear.itemId}（${detail}），獲得 ${fmt(price)} 卡普拉點數？`
            + (sockets.length ? `插著的 ${sockets.length} 張卡片會退回卡片倉庫。` : ""),
          run: () => execute(() => {
            const fresh = readSave(); // 交易當下重讀驗證
            const result = applySellGear(fresh.account, fresh.characters, gear.uid);
            commit(fresh.accountRaw, result.account);
            return `已賣出，獲得 ${fmt(result.price)} 點`
              + (result.returnedCards.length ? `，退回卡片 ${result.returnedCards.length} 張` : "");
          }),
        }),
      }));
    }
    if (filteredGear.length > shown.length) {
      const note = document.createElement("p");
      note.textContent = `裝備太多，只顯示價格最高的 ${shown.length} 件（此分類共 ${filteredGear.length} 件）。`;
      list.append(note);
    }
    for (const kind of ["cards", "materials"]) {
      if (sellFilter.cat !== "all" && sellFilter.cat !== kind) continue;
      const map = account[kind] ?? {};
      for (const [id, count] of Object.entries(map)) {
        if (!(count > 0)) continue;
        const unit = stackSellPrice(kind, id);
        list.append(row({
          icon: iconUrl(kind === "cards" ? "cards" : "items", id),
          title: `${kind === "cards" ? "卡片" : "材料"} #${id} ×${fmt(count)}`,
          detail: `單價 ${fmt(unit)} 點`,
          priceText: `${fmt(unit)} 點/個`,
          buttonText: "賣出",
          onClick: () => askConfirm({
            text: `賣出${kind === "cards" ? "卡片" : "材料"} #${id}，單價 ${fmt(unit)} 點，選擇數量後確認。`,
            maxQty: Math.trunc(count),
            run: qty => execute(() => {
              const fresh = readSave();
              const result = applySellStack(fresh.account, kind, id, qty);
              commit(fresh.accountRaw, result.account);
              return `已賣出 ${qty} 個，獲得 ${fmt(result.price)} 點`;
            }),
          }),
        }));
      }
    }
    if (!list.querySelector(".market-row")) {
      const empty = document.createElement("p");
      empty.textContent = gearRows.length || stackKinds.length
        ? "此分類沒有可賣的物品，換個分類看看。"
        : "倉庫沒有可賣的未裝備裝備、卡片或材料。";
      list.append(empty);
    }
  }

  function renderBuy(list, account) {
    const dateKey = todayKey();
    const stock = dailyStock(dateKey);
    let state;
    try { state = normalizeMarketState(readJson(MARKET_KEY).value, dateKey); }
    catch { state = { date: dateKey, bought: {} }; }
    const head = document.createElement("p");
    head.textContent = `今日（${dateKey}）庫存，每日輪替、限購，隔日重置。`;
    list.append(head);
    chipRow(list, [
      { id: "all", name: "全部" },
      { id: "materials", name: "材料" },
      { id: "cards", name: "卡片" },
      { id: "jewels", name: "寶石" },
    ], buyFilter, id => { buyFilter = id; });
    for (const entry of BUY_CATALOG) {
      if (buyFilter !== "all" && entry.kind !== buyFilter) continue;
      const bought = state.bought[entry.entryId] ?? 0;
      const left = (stock.get(entry.entryId) ?? 0) - bought;
      const limitLeft = entry.dailyLimit - bought;
      const canBuy = Math.min(left, limitLeft);
      const el = row({
        icon: entry.kind === "jewels" ? null : iconUrl(entry.kind === "cards" ? "cards" : "items", entry.id),
        title: `${entry.name} #${entry.id}`,
        detail: left <= 0 ? "今日未販售或已售完"
          : `今日剩 ${left} 個 · 限購 ${entry.dailyLimit}（已買 ${bought}）`,
        priceText: `${fmt(entry.buyPrice)} 點`,
        buttonText: "買入",
        onClick: () => askConfirm({
          text: `買入 ${entry.name} #${entry.id}，單價 ${fmt(entry.buyPrice)} 卡普拉點數，選擇數量後確認。`,
          maxQty: Math.max(1, canBuy),
          run: qty => execute(() => {
            const fresh = readSave();
            const freshState = readJson(MARKET_KEY).value;
            const result = applyBuy(fresh.account, freshState, entry.entryId, qty, todayKey());
            commit(fresh.accountRaw, result.account, result.marketState);
            return `已買入 ${qty} 個，花費 ${fmt(result.cost)} 點`;
          }),
        }),
      });
      el.querySelector("button").disabled = busy || canBuy <= 0 || (account.kafra ?? 0) < entry.buyPrice;
      list.append(el);
    }
  }

  // ---- 玩家交易所分頁 ----
  let player = null; // {account, escrow, listings, myListings, receipts}
  let playerBusy = false;
  const search = { kind: "", q: "", sort: "new" };

  const apiBase = () => playerApiBase(localStorage);
  function ensureToken() {
    let token = localStorage.getItem(TOKEN_KEY);
    if (!validPlayerToken(token ?? "")) {
      token = generateToken();
      localStorage.setItem(TOKEN_KEY, token);
    }
    return token;
  }
  async function api(path, { method = "GET", body } = {}) {
    const res = await fetch(apiBase() + path, {
      method,
      headers: {
        Authorization: `Bearer ${ensureToken()}`,
        ...(body ? { "Content-Type": "application/json" } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    const data = await res.json().catch(() => null);
    if (!res.ok) throw new MarketError(data?.message ?? `交易所伺服器錯誤（${res.status}）`);
    return data;
  }
  const LISTING_SCAN_PAGES = 10; // 分類篩選最多掃 10 頁 × 30 = 300 筆
  async function loadListings() {
    const base = `/api/listings?kind=${encodeURIComponent(search.kind)}`
      + `&q=${encodeURIComponent(search.q)}&sort=${search.sort}`;
    const first = await api(base);
    if (playerCat === "all" || first.listings.length < first.pageSize) {
      return { listings: first.listings, truncated: false };
    }
    const pages = await Promise.all(
      Array.from({ length: LISTING_SCAN_PAGES - 1 }, (_, i) => api(`${base}&page=${i + 2}`)));
    const all = [first, ...pages].flatMap(p => p.listings);
    return {
      listings: all,
      truncated: pages[pages.length - 1].listings.length >= first.pageSize,
    };
  }
  async function loadPlayer() {
    await api("/api/register", { method: "POST", body: { token: ensureToken() } });
    const [me, esc, listings, mine, pending] = await Promise.all([
      api("/api/me"), api("/api/escrow"),
      loadListings(),
      api("/api/my/listings"), api("/api/withdraw/pending"),
    ]);
    player = {
      account: me.account, escrow: esc.escrow, listings: listings.listings,
      listingsTruncated: listings.truncated,
      myListings: mine.listings, receipts: pending.receipts,
    };
  }
  function appliedReceipts() {
    try { return new Set(JSON.parse(localStorage.getItem(APPLIED_RECEIPTS_KEY) ?? "[]")); }
    catch { return new Set(); }
  }
  // 提領收據寫回本機（已套用過就跳過寫入，只補 confirm），成功後向後端確認。
  async function settleReceipt(receipt) {
    const applied = appliedReceipts();
    let summary = "收據已處理";
    if (!applied.has(receipt.receiptId)) {
      const fresh = readSave();
      const result = applyWithdrawPayload(fresh.account, receipt.payload);
      commit(fresh.accountRaw, result.account);
      applied.add(receipt.receiptId);
      localStorage.setItem(APPLIED_RECEIPTS_KEY, JSON.stringify([...applied].slice(-200)));
      summary = result.summary;
    }
    await api("/api/withdraw/confirm", { method: "POST", body: { receiptId: receipt.receiptId } });
    return summary;
  }
  async function playerAction(run) {
    if (playerBusy || busy) return;
    playerBusy = true;
    try {
      const message = await run();
      await loadPlayer();
      if (message) status(message);
    } catch (error) {
      status(error instanceof MarketError ? error.message : `操作失敗：${error.message}`);
      try { await loadPlayer(); } catch { /* 保持舊資料 */ }
    } finally {
      playerBusy = false;
      closeConfirm();
      render();
    }
  }
  function section(list, title) {
    const h = document.createElement("h3");
    h.className = "market-section";
    h.textContent = title;
    list.append(h);
    return h;
  }
  function note(list, text) {
    const p = document.createElement("p");
    p.className = "market-note";
    p.textContent = text;
    list.append(p);
  }
  function inputRow(list, { label, placeholder, buttonText, onClick, type = "text", value = "" }) {
    const el = document.createElement("div");
    el.className = "market-row";
    const main = document.createElement("div");
    main.className = "market-row-main";
    const t = document.createElement("strong"); t.textContent = label;
    const input = document.createElement("input");
    input.type = type; input.placeholder = placeholder; input.value = value;
    input.className = "market-input";
    main.append(t, input);
    const btn = document.createElement("button");
    btn.type = "button"; btn.textContent = buttonText;
    btn.onclick = () => onClick(input.value.trim());
    el.append(main, btn);
    list.append(el);
    return input;
  }
  const gearTitle = gear => `${gearCategoryName(gearCategory(gear.itemId))} #${gear.itemId}`;
  const catMatch = entry => playerCat === "all"
    || (entry.kind === "gear" && gearCategory(entry.gear.itemId) === playerCat);
  const gearDetail = gear => [
    QUALITY_NAMES[Math.min(5, Math.max(0, Math.trunc(gear.quality ?? 0)))] ?? "",
    `T${gear.tier ?? 1}`, gear.refine ? `+${gear.refine}` : "",
    gear.ilvl ? `ilvl ${gear.ilvl}` : "",
    gear.affixes?.length ? `詞綴 ${gear.affixes.length}` : "",
    (gear.cards ?? []).some(c => c !== null) ? "有插卡" : "",
  ].filter(Boolean).join(" · ");
  const escrowTitle = e => e.kind === "gear" ? gearTitle(e.gear)
    : `${{ cards: "卡片", materials: "材料", jewels: "寶石" }[e.kind]} #${e.itemId} ×${fmt(e.qty)}`;

  function renderPlayer(list, save) {
    if (!apiBase()) {
      note(list, "玩家交易所尚未開通（後端未部署）。NPC 賣出／買入不受影響。");
      return;
    }
    if (!player) {
      note(list, "連線交易所中…");
      playerAction(async () => { await loadPlayer(); return ""; });
      return;
    }
    const acc = player.account;
    section(list, `我的帳本：${acc.nickname}`);
    note(list, `帳本餘額 ${fmt(acc.balance)} 點 · 待領款 ${fmt(acc.pending)} 點 · 本機倉庫 ${fmt(save.account.kafra ?? 0)} 點。`
      + "上架成交收 5% 手續費（燃燒）。裝備同一件只能存入交易所一次（防複製），提領回倉庫後不能再存入。");
    if (acc.pending > 0) {
      list.append(row({
        title: `待領款 ${fmt(acc.pending)} 點`, detail: "成交收入，領進帳本餘額後可提領回倉庫",
        priceText: `${fmt(acc.pending)} 點`, buttonText: "領款",
        onClick: () => playerAction(async () => {
          const r = await api("/api/claim", { method: "POST", body: {} });
          return `已領款 ${fmt(r.claimed)} 點進帳本`;
        }),
      }));
    }
    for (const receipt of player.receipts) {
      list.append(row({
        title: "未完成提領收據", detail: "上次提領未完成，按下完成寫回倉庫（不會重複發放）",
        priceText: "", buttonText: "完成提領",
        onClick: () => playerAction(() => settleReceipt(receipt)),
      }));
    }
    inputRow(list, {
      label: "暱稱", placeholder: "2–16 字", buttonText: "設定暱稱", value: acc.nickname,
      onClick: value => playerAction(async () => {
        if (!validNickname(value)) throw new MarketError("暱稱須為 2–16 字（中英數、空白、_、-）");
        await api("/api/nickname", { method: "POST", body: { nickname: value } });
        return "暱稱已更新";
      }),
    });
    inputRow(list, {
      label: "存入 kafra 到帳本", placeholder: "金額（每日上限 1,000,000）", type: "number",
      buttonText: "存入",
      onClick: value => askConfirm({
        text: `存入 ${value} 卡普拉點數到交易所帳本？存入後要用提領才能拿回倉庫。`,
        run: () => playerAction(async () => {
          const amount = Math.trunc(Number(value));
          if (!(amount > 0)) throw new MarketError("金額必須大於 0");
          const fresh = readSave();
          if ((fresh.account.kafra ?? 0) < amount) throw new MarketError("本機倉庫點數不足");
          await api("/api/deposit/kafra", { method: "POST", body: { amount } });
          const after = readSave();
          commit(after.accountRaw, applyDepositKafra(after.account, amount).account);
          return `已存入 ${fmt(amount)} 點到帳本`;
        }),
      }),
    });
    inputRow(list, {
      label: "提領 kafra 回倉庫", placeholder: "金額", type: "number", buttonText: "提領",
      onClick: value => playerAction(async () => {
        const amount = Math.trunc(Number(value));
        if (!(amount > 0)) throw new MarketError("金額必須大於 0");
        const receipt = await api("/api/withdraw", { method: "POST", body: { type: "kafra", amount } });
        return settleReceipt(receipt);
      }),
    });

    section(list, "存入物品到託管");
    const allGearRows = sellableGear(save.account, save.characters);
    const gearRows = allGearRows
      .filter(({ gear }) => catMatch({ kind: "gear", gear })).slice(0, 50);
    for (const { gear } of gearRows) {
      list.append(row({
        icon: iconUrl("items", gear.itemId), title: gearTitle(gear), detail: gearDetail(gear),
        priceText: "", buttonText: "存入",
        onClick: () => askConfirm({
          text: `存入${gearTitle(gear)}到交易所託管？同一件裝備只能存入一次，提領回來後不能再存入。`,
          run: () => playerAction(async () => {
            await api("/api/deposit/gear", { method: "POST", body: { gear } });
            const fresh = readSave();
            commit(fresh.accountRaw, applyDepositGear(fresh.account, fresh.characters, gear.uid).account);
            return "裝備已存入託管，可在下方上架";
          }),
        }),
      }));
    }
    for (const kind of ["cards", "materials", "jewels"]) {
      for (const [id, count] of Object.entries(save.account[kind] ?? {})) {
        if (!(count > 0)) continue;
        list.append(row({
          icon: kind === "jewels" ? null : iconUrl(kind === "cards" ? "cards" : "items", id),
          title: `${{ cards: "卡片", materials: "材料", jewels: "寶石" }[kind]} #${id} ×${fmt(count)}`,
          detail: "疊加物每日存入總上限 200 個", priceText: "", buttonText: "存入",
          onClick: () => askConfirm({
            text: `存入 #${id} 到託管，選擇數量後確認。`, maxQty: Math.min(999, Math.trunc(count)),
            run: qty => playerAction(async () => {
              await api("/api/deposit/stack", { method: "POST", body: { kind, id, qty } });
              const fresh = readSave();
              commit(fresh.accountRaw, applyDepositStack(fresh.account, kind, id, qty).account);
              return `已存入 ${qty} 個到託管`;
            }),
          }),
        }));
      }
    }
    if (!gearRows.length) {
      note(list, allGearRows.length && playerCat !== "all"
        ? "此分類沒有可存入的未裝備裝備（分類篩選在下方上架清單調整）。"
        : "倉庫沒有可存入的未裝備裝備。");
    }

    section(list, "我的託管（上架／提領）");
    const escrowShown = player.escrow.filter(catMatch);
    if (!player.escrow.length) note(list, "託管是空的，先存入物品。");
    else if (!escrowShown.length) note(list, "此分類的託管是空的（分類篩選在下方上架清單調整）。");
    for (const e of escrowShown) {
      const el = row({
        icon: e.kind === "gear" ? iconUrl("items", e.gear.itemId)
          : e.kind === "jewels" ? null : iconUrl(e.kind === "cards" ? "cards" : "items", e.itemId),
        title: escrowTitle(e),
        detail: e.kind === "gear" ? gearDetail(e.gear) : "上架數量預設全部",
        priceText: "", buttonText: "提領回倉庫",
        onClick: () => playerAction(async () => {
          const receipt = await api("/api/withdraw", {
            method: "POST", body: { type: "escrow", escrowId: e.id },
          });
          return settleReceipt(receipt);
        }),
      });
      const priceInput = document.createElement("input");
      priceInput.type = "number"; priceInput.min = "1"; priceInput.placeholder = "售價";
      priceInput.className = "market-input market-price-input";
      const listBtn = document.createElement("button");
      listBtn.type = "button"; listBtn.textContent = "上架";
      listBtn.onclick = () => {
        const price = Math.trunc(Number(priceInput.value));
        if (!(price > 0)) { status("請先輸入售價（正整數）"); return; }
        askConfirm({
          text: `以 ${fmt(price)} 點上架${escrowTitle(e)}？成交後實收 ${fmt(sellerGets(price))} 點（扣 5% 手續費）。`,
          run: () => playerAction(async () => {
            await api("/api/listings", { method: "POST", body: { escrowId: e.id, price } });
            return "已上架";
          }),
        });
      };
      el.append(priceInput, listBtn);
      list.append(el);
    }

    section(list, "我的上架");
    const mineShown = player.myListings.filter(catMatch);
    if (!player.myListings.length) note(list, "目前沒有上架中的物品。");
    else if (!mineShown.length) note(list, "此分類目前沒有上架中的物品。");
    for (const l of mineShown) {
      list.append(row({
        icon: l.kind === "gear" ? iconUrl("items", l.gear.itemId)
          : l.kind === "jewels" ? null : iconUrl(l.kind === "cards" ? "cards" : "items", l.itemId),
        title: escrowTitle(l), detail: l.kind === "gear" ? gearDetail(l.gear) : "",
        priceText: `${fmt(l.price)} 點`, buttonText: "下架",
        onClick: () => playerAction(async () => {
          await api(`/api/listings/${l.id}/cancel`, { method: "POST", body: {} });
          return "已下架，物品回到託管";
        }),
      }));
    }

    section(list, "玩家上架清單");
    const controls = document.createElement("div");
    controls.className = "market-row";
    const kindSelect = document.createElement("select");
    kindSelect.className = "market-input";
    for (const [value, label] of [["", "全部種類"], ["gear", "裝備"], ["cards", "卡片"], ["materials", "材料"], ["jewels", "寶石"]]) {
      const opt = document.createElement("option");
      opt.value = value; opt.textContent = label; opt.selected = search.kind === value;
      kindSelect.append(opt);
    }
    const qInput = document.createElement("input");
    qInput.placeholder = "搜尋物品編號"; qInput.value = search.q; qInput.className = "market-input";
    const sortSelect = document.createElement("select");
    sortSelect.className = "market-input";
    for (const [value, label] of [["new", "最新"], ["price_asc", "價格低→高"], ["price_desc", "價格高→低"]]) {
      const opt = document.createElement("option");
      opt.value = value; opt.textContent = label; opt.selected = search.sort === value;
      sortSelect.append(opt);
    }
    const searchBtn = document.createElement("button");
    searchBtn.type = "button"; searchBtn.textContent = "搜尋";
    searchBtn.onclick = () => {
      search.kind = kindSelect.value; search.q = qInput.value.trim(); search.sort = sortSelect.value;
      if (search.kind !== "" && search.kind !== "gear") playerCat = "all";
      playerAction(async () => "");
    };
    controls.append(kindSelect, qInput, sortSelect, searchBtn);
    list.append(controls);
    chipRow(list, [
      { id: "all", name: "全部裝備" },
      ...GEAR_CATEGORIES.map(c => ({ id: c.id, name: c.name })),
    ], playerCat, id => {
      playerCat = id;
      if (id !== "all") search.kind = "gear";
      playerAction(async () => "");
    });
    const listingsShown = player.listings.filter(catMatch);
    if (playerCat !== "all" && player.listingsTruncated) {
      note(list, `分類篩選掃描前 ${LISTING_SCAN_PAGES * 30} 筆上架，更舊的同分類物品可能未顯示；可用搜尋編號縮小範圍。`);
    }
    if (!listingsShown.length) {
      note(list, playerCat !== "all"
        ? "此分類目前沒有上架物品，換個分類看看。"
        : "目前沒有符合的上架物品。");
    }
    for (const l of listingsShown) {
      const mine = l.sellerId === acc.id;
      const el = row({
        icon: l.kind === "gear" ? iconUrl("items", l.gear.itemId)
          : l.kind === "jewels" ? null : iconUrl(l.kind === "cards" ? "cards" : "items", l.itemId),
        title: escrowTitle(l),
        detail: `${l.kind === "gear" ? gearDetail(l.gear) + " · " : ""}賣家 ${l.sellerName ?? "無名玩家"}`,
        priceText: `${fmt(l.price)} 點`, buttonText: mine ? "我的上架" : "購買",
        onClick: () => askConfirm({
          text: `以 ${fmt(l.price)} 點購買${escrowTitle(l)}？從帳本餘額扣款，物品進你的託管。`,
          run: () => playerAction(async () => {
            await api(`/api/listings/${l.id}/buy`, { method: "POST", body: {} });
            return "購買成功，物品已進託管，可提領回倉庫";
          }),
        }),
      });
      el.querySelector("button").disabled = mine || playerBusy;
      list.append(el);
    }

    section(list, "帳號 token（換裝置用）");
    note(list, "token 是你的交易所帳號鑰匙，遺失無法找回、不要給別人。換裝置時在新裝置貼上恢復。");
    const tokenInput = inputRow(list, {
      label: "我的 token", placeholder: "", buttonText: "複製 token", value: ensureToken(),
      onClick: async value => {
        try { await navigator.clipboard.writeText(value); status("token 已複製，請存到安全的地方"); }
        catch { status("複製失敗，請手動選取 token 文字複製"); }
      },
    });
    tokenInput.readOnly = true;
    inputRow(list, {
      label: "恢復 token", placeholder: "貼上舊裝置的 token", buttonText: "恢復帳號",
      onClick: value => askConfirm({
        text: "恢復舊 token 會切換到那個交易所帳號，目前這台裝置的帳本將無法再存取（除非你也備份了目前 token）。確定？",
        run: () => playerAction(async () => {
          if (!validPlayerToken(value)) throw new MarketError("token 格式錯誤");
          localStorage.setItem(TOKEN_KEY, value.trim());
          player = null;
          await loadPlayer();
          return "已切換到恢復的帳號";
        }),
      }),
    });
  }

  function render() {
    get("tab-sell").setAttribute("aria-selected", String(tab === "sell"));
    get("tab-buy").setAttribute("aria-selected", String(tab === "buy"));
    get("tab-player").setAttribute("aria-selected", String(tab === "player"));
    const list = get("list");
    list.replaceChildren();
    let save;
    try { save = readSave(); }
    catch (error) {
      get("kafra").textContent = "";
      status(error.message);
      return;
    }
    get("kafra").textContent = `卡普拉點數 ${fmt(save.account.kafra ?? 0)}`;
    try {
      if (tab === "sell") renderSell(list, save.account, save.characters);
      else if (tab === "buy") renderBuy(list, save.account);
      else renderPlayer(list, save);
    } catch (error) {
      status(error instanceof MarketError ? error.message : `讀取失敗：${error.message}`);
    }
  }

  get("tab-sell").onclick = () => { tab = "sell"; closeConfirm(); render(); };
  get("tab-buy").onclick = () => { tab = "buy"; closeConfirm(); render(); };
  get("tab-player").onclick = () => { tab = "player"; closeConfirm(); render(); };
  get("cancel").onclick = closeConfirm;
  get("ok").onclick = () => {
    if (!pending || busy) return;
    const qty = Math.min(pending.maxQty, Math.max(1, Math.trunc(Number(get("qty").value) || 1)));
    pending.run(qty);
  };
  get("close").onclick = () => dialog.close();
  dialog.addEventListener("close", () => {
    closeConfirm();
    if (dirty) { dirty = false; location.reload(); }
  });

  return {
    open() { status(""); render(); if (!dialog.open) dialog.showModal(); },
    destroy() { dialog.remove(); css.remove(); },
  };
}
