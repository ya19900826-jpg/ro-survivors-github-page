const SPEEDS = [1, 2, 3];
const COMPACT_KEY = "ro-survivors:battle-compact-drops";
const AUTO_OPEN_KEY = "ro-survivors:battle-auto-open";
const AUTO_SELL_KEY = "ro-survivors:battle-auto-sell";
const icon = paths => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths}</svg>`;
const ICONS = {
  compact: icon('<path d="m12 3 6 7-6 7-6-7Z"/><path d="M5 21h14M3 14l2 3m16-3-2 3"/>'),
  autoPick: icon('<rect x="8" y="3" width="12" height="17" rx="2"/><path d="M4 7v13a2 2 0 0 0 2 2m5-10 2 2 4-4"/>'),
  autoChest: icon('<path d="M3 11h18v9H3Zm0 0V8a5 5 0 0 1 5-5h8a5 5 0 0 1 5 5v3M8 3v8m8-8v8"/><rect x="10" y="10" width="4" height="5" rx="1"/>'),
  autoDeity: icon('<ellipse cx="12" cy="5" rx="6" ry="2"/><path d="m12 9 2.2 4.5 4.8.7-3.5 3.4.8 4.8-4.3-2.3-4.3 2.3.8-4.8-3.5-3.4 4.8-.7Z"/>'),
  speed: icon('<path d="m3 5 9 7-9 7Zm9 0 9 7-9 7"/>'),
  autoSell: icon('<circle cx="12" cy="12" r="8.5"/><path d="M14.8 9.2c-.5-.9-1.6-1.4-2.8-1.4-1.6 0-2.8.8-2.8 2.1 0 2.9 5.8 1.4 5.8 4.3 0 1.3-1.3 2.1-3 2.1-1.3 0-2.4-.5-2.9-1.4M12 6v1.8m0 8.4V18"/>'),
};

export function nextBattleSpeed(speed) {
  return SPEEDS[(SPEEDS.indexOf(speed) + 1) % SPEEDS.length];
}

// Auto deity goes to the most-upgraded skill; among equals a marked skill
// wins, then a random one, like the auto card pick.
export function pickSkillDeity(game, skills, random = Math.random) {
  if (!skills?.length) return null;
  const rank = id => game.weapons?.find(weapon => weapon.id === id)?.rank ?? 0;
  const best = Math.max(...skills.map(rank));
  const top = skills.filter(id => rank(id) === best);
  return top.find(id => game.focused?.has(id)) ?? top[Math.floor(random() * top.length)];
}

// Auto deity is its own switch, like auto cards and auto chests.
export function wantsAutoDeity(game) {
  return !!game.autoDeity;
}

// Settle a missing deity: the open deity picker, or the slot's "!".
function resolveAutoDeity(game, adapters) {
  if (!wantsAutoDeity(game) || game.hand?.level?.length || game.hand?.chest?.length
      || !game.needsSkillDeity?.()) return false;
  if (game.state !== "levelup" && game.state !== "playing") return false;
  const choice = pickSkillDeity(game, game.skillDeitySkills());
  if (!choice) return false;
  if (game.state === "levelup") adapters.closePicker();
  game.chooseSkillDeity(choice);
  return true;
}

// Reuse the current offer, including rerolls, and leave incompatible chest
// replacements in the player's hands.
export function resolveBattleAutoChoice(game, kind, adapters) {
  if (game.standaloneParty?.room?.pvpRules === "duel") return false;
  if (kind === "autoDeity") return resolveAutoDeity(game, adapters);
  if (game.state !== "levelup") return false;
  if (kind === "autoPick" && game.autoPick && game.pendingLevelUps > 0 && game.hand?.level?.length) {
    const choice = adapters.pickLevel(game, game.hand.level);
    adapters.closePicker();
    game.choose(choice);
    return true;
  }
  if (kind === "autoChest" && game.autoChest && game.hand?.chest?.length) {
    const choices = game.hand.chest.filter(choice => {
      const current = game.runItems.slots.get(choice.slot);
      return !current || current.item === choice.item;
    });
    if (!choices.length) return false;
    const choice = adapters.pickChest(game, choices);
    adapters.closePicker();
    game.chooseChest(choice);
    return true;
  }
  return false;
}

// 賣出: gear of the chosen quality or lower is marked when picked up and sold to the
// Ore Merchant when the run is saved. Off is null; cards and eggs are never sold.
export function wantsAutoSell(game, quality) {
  const limit = game?.autoSell;
  return Number.isInteger(limit) && limit >= 0 && Number.isInteger(quality) && quality >= 0 && quality <= limit;
}

export function readAutoSell(storage, qualities) {
  try {
    const saved = storage?.getItem(AUTO_SELL_KEY);
    const quality = saved == null || saved === "" ? NaN : Number(saved);
    return Number.isInteger(quality) && quality >= 0 && quality < qualities ? quality : null;
  } catch { return null; /* Session-only setting. */ }
}

export function canSimplifyBattleDrop(drop) {
  return ["gear", "card", "egg"].includes(drop.kind) && !drop.roll && !drop.result;
}

export function battleControlKeys(game) {
  // Party runs and world boss runs keep a fixed speed: no speed button.
  if (game.standaloneParty?.room?.pvpRules === "duel") return [];
  return game.standaloneParty || game.script?.worldRun || game.script?.raid || game.script?.guildWar ? ["autoPick", "autoChest", "autoDeity", "autoSell"] : ["speed", "compact", "autoPick", "autoChest", "autoDeity", "autoSell"];
}

// The tower has a minimap even though it doesn't use the battle shortcuts.
export function mountMinimapToggle(root, endless, text) {
  const key = endless ? "ro-survivors:tower-minimap-open" : "ro-survivors:battle-minimap-open";
  const button = root.querySelector("#minimap-toggle");
  const body = root.querySelector("#minimap-body");
  const events = new AbortController();
  const options = { signal: events.signal };

  function setOpen(open) {
    body.hidden = !open;
    button.setAttribute("aria-expanded", String(open));
    button.title = open
      ? text("Ocultar minimapa", "Close minimap", "關閉小地圖", "Ocultar minimapa", "ミニマップを閉じる")
      : text("Mostrar minimapa", "Open minimap", "開啟小地圖", "Mostrar minimapa", "ミニマップを開く");
    button.setAttribute("aria-label", button.title);
  }
  let open = true;
  try { open = localStorage.getItem(key) !== "0"; } catch { /* Storage unavailable. */ }
  setOpen(open);
  window.addEventListener("ro-lang", () => setOpen(!body.hidden), options);
  button.addEventListener("click", event => {
    event.stopPropagation();
    setOpen(body.hidden);
    try { localStorage.setItem(key, body.hidden ? "0" : "1"); } catch { /* Current battle only. */ }
  }, options);
  for (const type of ["pointerdown", "pointerup", "dblclick"]) {
    button.addEventListener(type, event => event.stopPropagation(), options);
  }
  button.addEventListener("keydown", event => {
    if (event.key === " " || event.key === "Enter") event.stopPropagation();
  }, options);
  return { get collapsed() { return body.hidden; }, destroy() { events.abort(); } };
}

export function mountBattleControls({ game, enabled, text, getSpeed, setSpeed,
  pickLevel, pickChest, closePicker, checkpoint, dropName, toast, qualities = [],
  root = document.getElementById("battle-controls"), storage }) {
  if (!root || !enabled || game.standaloneParty?.room?.pvpRules === "duel" || game.endless || game.isStory || game.coop && !game.standaloneParty) return null;
  // The auto group starts open on desktop and collapsed on phones (touch or narrow screens),
  // where it would cover the battle; the player's last choice is remembered either way.
  let compact = false, settingsStorage;
  let autoOpen = !globalThis.matchMedia?.("(pointer: coarse), (max-width: 720px)").matches;
  try {
    settingsStorage = storage ?? globalThis.localStorage;
    compact = !game.standaloneParty && settingsStorage?.getItem(COMPACT_KEY) === "1";
    const saved = settingsStorage?.getItem(AUTO_OPEN_KEY);
    if (saved === "1" || saved === "0") autoOpen = saved === "1";
  } catch { /* Session-only setting. */ }
  // The sell threshold is a device setting like the other shortcuts, so it carries into the next run.
  game.autoSell = qualities.length ? readAutoSell(settingsStorage, qualities.length) : null;
  const labels = {
    compact: () => text("Omitir presentación del botín", "Skip drop display", "略過掉落展示", "Pular exibição dos drops", "ドロップ表示を省略"),
    autoPick: () => text("Auto habilidades", "Auto skills", "自動選取卡片", "Habilidades auto", "スキル自動"),
    autoChest: () => text("Auto cofres", "Auto chests", "自動選取寶箱", "Baús auto", "宝箱自動"),
    autoDeity: () => text("Auto Deity", "Auto deity", "自動選取神祇", "Deity auto", "神格自動"),
    autoSell: () => text("Venta auto", "Auto sell", "自動賣出", "Venda auto", "自動売却"),
    speed: () => text("Velocidad", "Battle speed", "戰鬥加速", "Velocidade", "戦闘速度"),
  };
  const shortLabels = {
    compact: () => text("Omitir", "Skip", "略過展示", "Pular", "表示省略"),
    autoPick: () => text("Cartas", "Cards", "選取卡片", "Cartas", "スキル"),
    autoChest: () => text("Cofre", "Chest", "選取寶箱", "Baú", "宝箱"),
    autoDeity: () => text("Deity", "Deity", "選取神祇", "Deity", "神格"),
    autoSell: () => text("Vender", "Sell", "賣出", "Vender", "売却"),
    speed: () => `${getSpeed()}×`,
  };
  const hints = {
    compact: text("Omite la presentación del botín; conserva los premios.", "Show drops as brief notices; keep every reward.", "略過掉落展示，改用簡短提示；獎勵照常取得。", "Mostra drops em avisos curtos; mantém os prêmios.", "報酬をそのまま獲得し、表示を短い通知にします。"),
    autoPick: text("Prioriza las habilidades enfocadas; las demás se eligen al azar.", "Prefer focused skills; otherwise choose at random.", "優先選擇已標記的技能，其餘依原規則隨機選擇。", "Prioriza habilidades marcadas; senão escolhe ao acaso.", "指定したスキルを優先し、それ以外はランダムに選びます。"),
    autoChest: text("Elige premios compatibles; los reemplazos se eligen a mano.", "Choose compatible rewards; select replacements by hand.", "自動選擇相容獎勵；需要替換現有物品時仍手動選擇。", "Escolhe prêmios compatíveis; trocas são manuais.", "適合する報酬を自動選択し、装備交換は手動で選びます。"),
    autoDeity: text("En Nv 20 la Deity va a la skill con más mejoras; en empate, a la enfocada.", "At Lv 20 the deity goes to your most-upgraded skill; a focused one wins a tie.", "Lv 20 時神祇自動放到升級次數最多的技能；同分時優先已標記的技能。", "No Nv 20 a Deity vai para a skill mais melhorada; no empate, a marcada.", "Lv 20 で神格を最も強化したスキルに付けます。同数なら指定したスキルを優先します。"),
    autoSell: text("Vende al Mercader de minerales el equipo de la calidad elegida o inferior al guardar la partida; las cartas no se venden. Pulsa otra vez para desactivarla.", "Sells gear of the chosen quality or lower to the Ore Merchant when the run is saved; cards are kept. Click again to turn it off.", "選擇品質後，該品質及以下的裝備會在結算時自動賣給礦石商人換卡普拉點數；卡片不會賣出。開啟時再點一次即關閉。", "Vende ao Mercador de minérios o equipamento da qualidade escolhida ou inferior ao salvar a partida; cartas não são vendidas. Toque de novo para desligar.", "選んだ品質以下の装備を、終了時に鉱石商人へ自動で売却します。カードは売却しません。もう一度押すとオフになります。"),
    speed: text("Cambiar 1× → 2× → 3× → 1×", "Cycle 1× → 2× → 3× → 1×", "點擊切換 1× → 2× → 3× → 1×", "Alternar 1× → 2× → 3× → 1×", "1× → 2× → 3× → 1× の順に切り替え"),
  };
  const buttons = new Map();
  const hud = root.closest("#hud");
  hud?.classList.add("has-battle-controls");
  root.replaceChildren();
  root.setAttribute("role", "group");
  root.setAttribute("aria-label", text("Opciones de combate", "Battle controls", "戰鬥快捷設定", "Opções de combate", "戦闘設定"));
  const autoGroup = document.createElement("div");
  autoGroup.className = "battle-auto-controls";
  autoGroup.setAttribute("role", "group");
  autoGroup.setAttribute("aria-labelledby", "battle-auto-title");
  const autoTitle = document.createElement("button");
  autoTitle.type = "button";
  autoTitle.id = "battle-auto-title";
  autoTitle.className = "battle-controls-title";
  autoTitle.setAttribute("aria-controls", "battle-auto-list");
  autoTitle.innerHTML = `<span class="battle-auto-title-label"></span><span class="battle-auto-chevron">${icon('<path d="m6 9 6 6 6-6"/>')}</span>`;
  const autoList = document.createElement("div");
  autoList.id = "battle-auto-list";
  autoList.className = "battle-auto-list";
  autoGroup.append(autoTitle, autoList);
  autoTitle.addEventListener("click", event => {
    event.stopPropagation();
    autoOpen = !autoOpen;
    try { settingsStorage?.setItem(AUTO_OPEN_KEY, autoOpen ? "1" : "0"); } catch { /* Session-only setting. */ }
    update();
  });
  for (const event of ["pointerdown", "pointerup", "dblclick"]) {
    autoTitle.addEventListener(event, e => e.stopPropagation());
  }
  autoTitle.addEventListener("keydown", event => {
    if ([" ", "Enter"].includes(event.key)) event.stopPropagation();
  });
  for (const key of battleControlKeys(game)) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "battle-control";
    button.dataset.battleControl = key;
    button.title = hints[key];
    button.innerHTML = `<span class="battle-control-icon">${ICONS[key]}</span><span class="battle-control-label"></span><span class="battle-control-check" aria-hidden="true">${icon('<path d="m5 12 4 4L19 6"/>')}</span>`;
    if (key === "autoSell") {
      button.setAttribute("aria-haspopup", "true");
      button.setAttribute("aria-controls", "battle-sell-menu");
    }
    button.addEventListener("click", event => {
      event.stopPropagation();
      if (game.state === "over" || game.player.dead) return;
      // 賣出 is its own switch: on, a press turns it off; off, a press opens the quality menu.
      if (key === "autoSell") {
        if (!wantsAutoSell(game, game.autoSell)) return setSellOpen(!sellOpen);
        setSellOpen(false);
        setAutoSell(null);
        return update();
      }
      if (key === "speed") setSpeed(nextBattleSpeed(getSpeed()));
      else if (key === "compact") {
        compact = !compact;
        try { settingsStorage?.setItem(COMPACT_KEY, compact ? "1" : "0"); } catch { /* Session-only setting. */ }
      } else {
        game[key] = !game[key];
        resolveBattleAutoChoice(game, key, { pickLevel, pickChest, closePicker });
      }
      checkpoint();
      update();
    });
    // Battle movement also listens on the page: keep control gestures local.
    for (const event of ["pointerdown", "pointerup", "dblclick"]) {
      button.addEventListener(event, e => e.stopPropagation());
    }
    button.addEventListener("keydown", event => {
      if ([" ", "Enter"].includes(event.key)) event.stopPropagation();
    });
    (key === "speed" ? root : autoList).append(button);
    buttons.set(key, button);
  }
  root.append(autoGroup);

  // 賣出 opens a menu beside the strip. The strip scrolls (and clips) on short screens,
  // so the menu lives in the HUD and is placed next to the button.
  const sellButton = buttons.get("autoSell");
  const sellMenu = document.createElement("div");
  sellMenu.id = "battle-sell-menu";
  sellMenu.className = "battle-sell-menu";
  sellMenu.setAttribute("role", "menu");
  sellMenu.hidden = true;
  let sellOpen = false;
  const qualityName = quality => String(qualities[quality]?.name ?? "");
  function setAutoSell(quality) {
    game.autoSell = quality;
    try {
      if (quality == null) settingsStorage?.removeItem(AUTO_SELL_KEY);
      else settingsStorage?.setItem(AUTO_SELL_KEY, String(quality));
    } catch { /* Session-only setting. */ }
    checkpoint();
  }
  // Selling covers the chosen quality and every lower one, so the menu checks that whole range,
  // and pointing at a quality previews the range it would cover.
  function markSellOptions(limit, attribute) {
    for (const option of sellMenu.querySelectorAll(".battle-sell-option")) {
      const covered = limit != null && Number(option.dataset.quality) <= limit;
      if (attribute === "aria-checked") option.setAttribute("aria-checked", String(covered));
      else option.classList.toggle("preview", covered);
    }
  }
  function renderSellMenu() {
    const options = qualities.map((_, quality) => {
      const option = document.createElement("button");
      option.type = "button";
      option.className = `battle-sell-option q${quality}`;
      option.dataset.quality = String(quality);
      option.setAttribute("role", "menuitemcheckbox");
      option.innerHTML = `<span class="battle-sell-name"></span><span class="battle-sell-check" aria-hidden="true">${icon('<path d="m5 12 4 4L19 6"/>')}</span>`;
      option.querySelector(".battle-sell-name").textContent = qualityName(quality);
      option.addEventListener("click", event => {
        event.stopPropagation();
        if (game.state === "over" || game.player.dead) return setSellOpen(false, true);
        // The menu stays open to show what is now sold; pressing elsewhere closes it.
        setAutoSell(quality);
        markSellOptions(quality, "aria-checked");
        update();
      });
      option.addEventListener("pointerenter", () => markSellOptions(quality, "preview"));
      option.addEventListener("focus", () => { if (option.matches(":focus-visible")) markSellOptions(quality, "preview"); });
      return option;
    });
    sellMenu.replaceChildren(...options);
    markSellOptions(wantsAutoSell(game, game.autoSell) ? game.autoSell : null, "aria-checked");
  }

  function placeSellMenu() {
    if (!sellButton || sellMenu.hidden) return;
    const host = sellMenu.offsetParent ?? document.body;
    const area = host.getBoundingClientRect(), at = sellButton.getBoundingClientRect(), strip = root.getBoundingClientRect();
    // HUD children carry the UI scale as CSS zoom, which also scales their own left/top.
    const zoom = Number.parseFloat(getComputedStyle(sellMenu).zoom) || 1;
    const { width } = sellMenu.getBoundingClientRect(), gap = 6;
    // Open toward the middle of the screen: left of the strip on the right side, and the reverse.
    const toLeft = at.left + at.width / 2 > (globalThis.innerWidth ?? area.width) / 2;
    let left = toLeft ? strip.left - width - gap : strip.right + gap;
    left = Math.max(area.left + 4, Math.min(left, area.right - width - 4));
    // Keep below the phone pause button, which is drawn above the HUD.
    let ceiling = area.top + 4;
    const pause = document.querySelector("#touch-ui .tc-pause")?.getBoundingClientRect();
    if (pause?.width && pause.left < left + width && pause.right > left) ceiling = Math.max(ceiling, pause.bottom + 4);
    // Short landscape phones scroll the list rather than run past the screen.
    sellMenu.style.maxHeight = `${Math.max(80, Math.floor((area.bottom - 4 - ceiling) / zoom))}px`;
    const { height } = sellMenu.getBoundingClientRect();
    // Line up with the button; a button low on the screen (phones) grows the menu upward instead.
    const below = at.top + height <= area.bottom - 4;
    const top = Math.max(ceiling, Math.min(below ? at.top : at.bottom - height, area.bottom - height - 4));
    sellMenu.style.left = `${Math.round((left - area.left) / zoom)}px`;
    sellMenu.style.top = `${Math.round((top - area.top) / zoom)}px`;
    sellMenu.dataset.side = toLeft ? "left" : "right";
  }

  function setSellOpen(open, refocus = false) {
    open = !!open && !!sellButton && !sellButton.disabled && !root.hidden;
    if (open === sellOpen) return;
    sellOpen = open;
    if (open) renderSellMenu();
    sellMenu.hidden = !open;
    sellButton?.setAttribute("aria-expanded", String(open));
    placeSellMenu();
    if (open) (sellMenu.querySelector('[aria-checked="true"]') ?? sellMenu.querySelector("button"))?.focus({ preventScroll: true });
    else if (refocus) sellButton?.focus({ preventScroll: true });
    update();
  }
  const menuEvents = new AbortController();
  if (sellButton) {
    sellButton.setAttribute("aria-expanded", "false");
    (hud ?? root.parentElement ?? document.body).append(sellMenu);
    // Battle movement also listens on the page: keep menu gestures local.
    for (const type of ["pointerdown", "pointerup", "dblclick"]) {
      sellMenu.addEventListener(type, event => event.stopPropagation());
    }
    sellMenu.addEventListener("pointerleave", () => markSellOptions(null, "preview"));
    sellMenu.addEventListener("keydown", event => {
      event.stopPropagation();
      const items = [...sellMenu.querySelectorAll("button")];
      const index = items.indexOf(document.activeElement);
      if (event.key === "Escape") { event.preventDefault(); setSellOpen(false, true); }
      else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
        event.preventDefault();
        items[(index + (event.key === "ArrowDown" ? 1 : -1) + items.length) % items.length]?.focus();
      }
    });
    document.addEventListener("pointerdown", event => {
      if (sellOpen && !sellMenu.contains(event.target) && !sellButton.contains(event.target)) setSellOpen(false);
    }, { capture: true, signal: menuEvents.signal });
    window.addEventListener("resize", placeSellMenu, { signal: menuEvents.signal });
  }

  let signature = "";
  function update() {
    root.hidden = game.state === "over";
    if (sellOpen && (root.hidden || !autoOpen || game.player.dead)) setSellOpen(false);
    const state = [compact, autoOpen, game.autoPick, game.autoChest, game.autoDeity, game.autoSell, sellOpen, getSpeed(), game.player.dead, labels.speed(), qualityName(game.autoSell ?? 0)];
    const next = JSON.stringify(state);
    if (signature === next) return;
    signature = next;
    autoTitle.querySelector(".battle-auto-title-label").textContent = text("Auto", "Auto", "自動", "Auto", "自動");
    autoTitle.setAttribute("aria-expanded", String(autoOpen));
    autoTitle.title = autoOpen ? text("Ocultar opciones auto", "Hide auto options", "收合自動設定", "Ocultar opções auto", "自動設定を閉じる")
      : text("Mostrar opciones auto", "Show auto options", "展開自動設定", "Mostrar opções auto", "自動設定を開く");
    autoList.hidden = !autoOpen;
    const on = text("Sí", "On", "開", "Ligado", "オン");
    const off = text("No", "Off", "關", "Desligado", "オフ");
    for (const [key, button] of buttons) {
      const selling = key === "autoSell" && wantsAutoSell(game, game.autoSell);
      const active = key === "compact" ? compact : key === "speed" ? getSpeed() > 1 : key === "autoSell" ? selling : !!game[key];
      const suffix = key === "speed" ? ` ${getSpeed()}×` : `${text(": ", ": ", "：", ": ", "：")}${selling ? qualityName(game.autoSell) : active ? on : off}`;
      const fullLabel = labels[key]() + suffix;
      const label = button.querySelector(".battle-control-label");
      label.textContent = shortLabels[key]();
      if (selling) {
        // "賣出" plus the chosen quality, written in that quality's colour.
        const quality = document.createElement("span");
        quality.className = `battle-sell-quality q${game.autoSell}`;
        quality.textContent = qualityName(game.autoSell);
        label.append(quality);
      }
      // The speed button shows only "2×"; its accessible name still says what it is.
      button.setAttribute("aria-label", key === "speed" ? fullLabel : shortLabels[key]() + suffix);
      button.title = `${fullLabel}\n${hints[key]}`;
      button.classList.toggle("active", active);
      button.classList.toggle("open", key === "autoSell" && sellOpen);
      button.disabled = game.player.dead;
      if (key === "autoSell") {
        if (selling) button.removeAttribute("aria-haspopup");
        else button.setAttribute("aria-haspopup", "true");
        if (selling) button.setAttribute("aria-pressed", "true");
        else button.removeAttribute("aria-pressed");
      } else if (key !== "speed") button.setAttribute("aria-pressed", String(active));
    }
    if (sellOpen) placeSellMenu();
  }
  update();
  // Portrait phones stack the strip under the buff icons, which wrap onto more rows as buffs
  // accumulate; follow their bottom edge so the strip never covers them.
  const buffs = hud?.querySelector("#buffs");
  const clearBuffs = () => {
    if (!buffs || !hud) return;
    const hudTop = hud.getBoundingClientRect().top, rect = buffs.getBoundingClientRect();
    root.style.setProperty("--battle-controls-top", rect.height > 0 ? `${Math.ceil(rect.bottom - hudTop + 6)}px` : "0px");
  };
  let buffWatch = null;
  if (buffs && typeof ResizeObserver === "function") {
    buffWatch = new ResizeObserver(clearBuffs);
    buffWatch.observe(buffs);
    clearBuffs();
  }
  return {
    update,
    reveal(drop, done) {
      if (drop.autoSold && canSimplifyBattleDrop(drop)) {
        toast(`${text("Vendido", "Sold", "已賣出", "Vendido", "売却")}${text(": ", ": ", "：", ": ", "：")}${dropName(drop)}`, drop.quality);
        drop.closed?.();
        done();
        return true;
      }
      if (!compact || !canSimplifyBattleDrop(drop)) return false;
      toast(dropName(drop), drop.quality);
      drop.closed?.();
      done();
      return true;
    },
    destroy() { menuEvents.abort(); sellMenu.remove(); buffWatch?.disconnect(); root.style.removeProperty("--battle-controls-top"); root.hidden = true; root.replaceChildren(); hud?.classList.remove("has-battle-controls"); },
  };
}
