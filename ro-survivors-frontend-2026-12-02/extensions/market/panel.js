// NPC 交易所面板。只用固定 markup + textContent，存檔資料不進 innerHTML。
import {
  ACCOUNT_KEY, CHARACTERS_KEY, MARKET_KEY, BACKUP_KEY,
  BUY_CATALOG, MarketError, dailyStock, todayKey, normalizeMarketState,
  sellableGear, stackSellPrice, applySellGear, applySellStack, applyBuy,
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
    '<button type="button" id="market-tab-buy" role="tab">買入</button></div>',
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
    const shown = gearRows.slice(0, 200);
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
        title: `裝備 #${gear.itemId}`,
        detail,
        priceText: `${fmt(price)} 點`,
        buttonText: "賣出",
        onClick: () => askConfirm({
          text: `賣出裝備 #${gear.itemId}（${detail}），獲得 ${fmt(price)} 卡普拉點數？`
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
    if (gearRows.length > shown.length) {
      const note = document.createElement("p");
      note.textContent = `裝備太多，只顯示價格最高的 ${shown.length} 件（共 ${gearRows.length} 件未裝備）。`;
      list.append(note);
    }
    for (const kind of ["cards", "materials"]) {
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
    if (!list.children.length) {
      const empty = document.createElement("p");
      empty.textContent = "倉庫沒有可賣的未裝備裝備、卡片或材料。";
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
    for (const entry of BUY_CATALOG) {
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

  function render() {
    get("tab-sell").setAttribute("aria-selected", String(tab === "sell"));
    get("tab-buy").setAttribute("aria-selected", String(tab === "buy"));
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
      else renderBuy(list, save.account);
    } catch (error) {
      status(error instanceof MarketError ? error.message : `讀取失敗：${error.message}`);
    }
  }

  get("tab-sell").onclick = () => { tab = "sell"; closeConfirm(); render(); };
  get("tab-buy").onclick = () => { tab = "buy"; closeConfirm(); render(); };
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
