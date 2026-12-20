// Phone-only presentation. Screen dimensions are CSS pixels, independent of window size.
const coarse = matchMedia("(pointer: coarse)");
const byId = id => document.getElementById(id);
const paths = {
  back: "M20 12H4m7-7-7 7 7 7",
  send: "M3 4l18 8-18 8 3-8zM6 12h14",
  prev: "M15 5l-7 7 7 7",
  next: "M9 5l7 7-7 7",
  down: "M5 9l7 7 7-7",
  menu: "M4 6h16M4 12h16M4 18h16",
  close: "M5 5l14 14M5 19L19 5",
  cloud: "M6 18a4.8 4.8 0 0 1-.5-9.5A6.5 6.5 0 0 1 18 9a4.5 4.5 0 0 1 0 9M12 20v-9m-3 3 3-3 3 3",
  manage: "M4 7h7m5 0h4M4 17h3m5 0h8M11 7a2.5 2.5 0 1 0 5 0 2.5 2.5 0 1 0-5 0M7 17a2.5 2.5 0 1 0 5 0 2.5 2.5 0 1 0-5 0",
  pin: "M20 10C20 16 12 22 12 22S4 16 4 10a8 8 0 1 1 16 0M9 10a3 3 0 1 0 6 0 3 3 0 1 0-6 0",
  heart: "M12 21 3.7 12.4C-1.8 5.5 6.7-.3 12 6.5 17.4-.3 25.8 5.6 20.3 12.4Z",
  users: "M5 8a3.6 3.6 0 1 0 7.2 0A3.6 3.6 0 1 0 5 8M2 20v-1a5 5 0 0 1 5-5h3a5 5 0 0 1 5 5v1m1-15a3.4 3.4 0 0 1 0 6.5M18 14a5 5 0 0 1 4 5v1",
  swap: "M3 7h17l-4-4M21 17H4l4 4",
  chat: "M4 17a8 8 0 0 1-1.5-5C2.5 7 6.7 3 12 3s9.5 4 9.5 9-4.3 8.5-9.5 8.5c-1.5 0-3-.2-4.2-.8L3 21l1-4ZM8 12h.1m3.9 0h.1m3.9 0h.1",
  gear: "M10 2h4l.7 2.6 2.4 1.3 2.5-.6 2 3.5-2 2v2.5l2 2-2 3.5-2.5-.7-2.4 1.3L14 22h-4l-.7-2.6-2.4-1.3-2.5.7-2-3.5 2-2v-2.5l-2-2 2-3.5 2.5.6 2.4-1.3zM8.5 12a3.5 3.5 0 1 0 7 0 3.5 3.5 0 1 0-7 0",
  potion: "M9 3h6M10 3v6a6.5 6.5 0 1 0 4 0V3M6 14q3-2 6 0t6 0",
  elixir: "M8 3h8m-6 0v6l-6 9q-1 3 2 3h12q3 0 2-3l-6-9V3M8 14h8",
  blessing: "M12 11c-3-5-7-3-10-7q0 6 5 8H4q2 5 6 4l2 4 2-4q4 1 6-4h-3q5-2 5-8c-3 4-7 2-10 7zM12 3v4M10 5h4",
  dish: "M3 12h18q-1 7-9 7t-9-7zM9 21h6M8 9c2-2-2-3 0-5m4 5c2-2-2-4 0-6m4 6c2-2-2-3 0-5",
  artifact: "M3 9l4-5h10l4 5-9 12zM3 9h18M10 5 8 9l4 12 4-12-2-4",
  lock: "M6 10h12a1 1 0 0 1 1 1v9H5v-9a1 1 0 0 1 1-1zM8 10V7a4 4 0 1 1 8 0v3M12 14v2",
};

function icon(name) {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("aria-hidden", "true");
  svg.classList.add("phone-icon");
  const path = document.createElementNS(svg.namespaceURI, "path");
  path.setAttribute("d", paths[name]);
  svg.append(path);
  return svg;
}

const labels = {
  en: ["Save", "Manage", "More", "Previous", "Next", "Close", "Chat", "Switch", "Map", "Empty slot"],
  zh: ["存檔", "角色管理", "其他選項", "上一位角色", "下一位角色", "關閉", "聊天", "換角", "地圖", "空欄位"],
  es: ["Guardar", "Gestionar", "Más", "Anterior", "Siguiente", "Cerrar", "Chat", "Cambiar", "Mapa", "Slot vacío"],
  pt: ["Salvar", "Gerenciar", "Mais", "Anterior", "Próximo", "Fechar", "Chat", "Trocar", "Mapa", "Vazio"],
  ja: ["セーブ", "キャラ管理", "その他", "前へ", "次へ", "閉じる", "チャット", "変更", "地図", "空き"],
};
const text = () => labels[document.documentElement.lang.slice(0, 2)] || labels.en;

function mountPhone() {
  const cleanup = [];
  const events = new AbortController();
  const {signal} = events;
  function add(parent, tag, name) {
    const el = document.createElement(tag);
    el.className = name;
    parent.append(el);
    cleanup.push(() => el.remove());
    return el;
  }
  function button(parent, name, symbol, click) {
    const el = add(parent, "button", name);
    el.type = "button";
    el.append(icon(symbol));
    el.onclick = click;
    return el;
  }
  function observe(node, options, callback) {
    const watcher = new MutationObserver(callback);
    watcher.observe(node, options);
    cleanup.push(() => watcher.disconnect());
  }
  function moveControl(id, parent) {
    const node = byId(id), marker = document.createComment(id);
    node.before(marker);
    parent.append(node);
    cleanup.push(() => marker.replaceWith(node));
  }

  const splash = byId("splash");
  const cast = add(splash, "div", "phone-cast");
  for (const sprite of ["mage", "archer", "swordsman", "poring"]) {
    const img = add(cast, "img", "");
    img.alt = "";
    img.src = "./splash/phone/" + sprite + ".png";
  }

  const select = byId("charselect"), slots = byId("slots");
  const title = select.querySelector(".select-window > .ro-title");
  const count = add(title, "small", "phone-count");
  const scene = add(select, "div", "phone-scene");
  const hero = add(scene, "canvas", "phone-hero");
  const identity = add(select.querySelector(".select-window .ro-body"), "div", "phone-identity");
  const top = add(select, "div", "phone-toolbar");
  // Keep the game's own exit handler, localized label and account-specific title.
  moveControl("pb-exit", top);
  const profile = button(top, "ro-btn phone-account", "down", () => openSheet(profile, ["profile-bar"]));
  const account = document.createElement("span");
  profile.prepend(account);
  const save = button(top, "ro-btn phone-save", "cloud", () => openSheet(save, ["save-code-actions", "save-transfer-actions"]));
  const saveName = add(save, "span", "");
  const more = button(top, "ro-btn phone-more", "menu", () => openSheet(more, ["btn-options","wiki-btn","talents-btn","news-btn","sp-lang"]));
  const manage = button(title, "phone-manage", "manage", () => openSheet(manage,
    ["slot-info", "btn-rename", "btn-move", "btn-sort", "btn-delete"]));
  const manageName = add(manage, "span", "");

  // Loan the original controls to the sheet. Their listeners, current enabled
  // state, file picker and save handling all stay with the original elements.
  const sheet = add(select, "div", "phone-sheet");
  sheet.hidden = true;
  const panel = add(sheet, "div", "ro-window");
  panel.setAttribute("role", "dialog");
  const heading = add(panel, "div", "ro-title");
  const caption = add(heading, "span", "");
  const dismiss = button(heading, "phone-dismiss", "close", closeSheet);
  const content = add(panel, "div", "phone-content");
  let restore = [], trigger;
  function closeSheet() {
    const returnFocus = sheet.contains(document.activeElement);
    sheet.hidden = true;
    for (const reset of restore) reset();
    restore = [];
    trigger?.setAttribute("aria-expanded", "false");
    if (returnFocus) trigger?.focus({preventScroll:true});
    trigger = null;
  }
  function openSheet(owner, ids) {
    closeSheet();
    trigger = owner;
    trigger.setAttribute("aria-expanded", "true");
    caption.textContent = owner.getAttribute("aria-label") || owner.textContent;
    panel.setAttribute("aria-label", caption.textContent);
    for (const id of ids) {
      const control = byId(id);
      const marker = document.createComment(id);
      control.before(marker);
      content.append(control);
      restore.push(() => marker.replaceWith(control));
    }
    sheet.hidden = false;
    content.scrollTop = 0;
    dismiss.focus({preventScroll: true});
  }
  sheet.onclick = event => {
    if (event.target === sheet || (event.target.closest("button,a") && !event.target.closest("#sp-lang"))) closeSheet();
  };
  select.addEventListener("keydown", event => {
    if (sheet.hidden) return;
    event.stopPropagation();
    if (event.key === "Escape") closeSheet();
  }, {signal});
  cleanup.push(closeSheet);

  function cycle(delta) {
    const choices = [...slots.querySelectorAll(".slot:not(.empty)")];
    const index = choices.findIndex(el => el.classList.contains("selected"));
    if (!choices.length) return;
    const start = index < 0 && delta > 0 ? -1 : Math.max(index, 0);
    choices[(start + delta + choices.length) % choices.length].click();
  }
  const previous = button(scene, "ro-btn phone-prev", "prev", () => cycle(-1));
  const next = button(scene, "ro-btn phone-next", "next", () => cycle(1));

  // The roster is rebuilt by the game. Copy the selected pose when it finishes
  // loading, without fetching a second sheet or running a second animation loop.
  function paintHero() {
    const source = slots.querySelector(".selected canvas");
    hero.hidden = !source;
    if (!source) return;
    hero.width = source.width;
    hero.height = source.height;
    hero.getContext("2d").drawImage(source, 0, 0);
  }
  function refreshSlots() {
    const selected = slots.querySelector(".selected");
    const occupied = slots.querySelectorAll(".slot:not(.empty)");
    const moving = !!slots.querySelector(".moving");
    count.textContent = occupied.length + " / " + slots.childElementCount;
    previous.hidden = next.hidden = moving || occupied.length < 2;
    identity.replaceChildren();
    const job = selected?.querySelector(".slot-job");
    if (job) {
      const name = document.createElement("strong"), role = document.createElement("span"), levels = document.createElement("small");
      name.textContent = selected.querySelector(".slot-name").textContent;
      role.textContent = job.firstChild.textContent;
      levels.textContent = job.lastChild.textContent;
      identity.append(name, role, levels);
    } else identity.textContent = byId("slot-info").textContent;
    paintHero();
    if (selected && !select.classList.contains("hidden")) {
      selected.scrollIntoView({block:"nearest", inline:"nearest"});
    }
  }
  observe(slots, {childList:true}, refreshSlots);
  observe(slots, {attributes:true, subtree:true, attributeFilter:["data-pose"]}, paintHero);
  observe(select, {attributes:true, attributeFilter:["class"]}, () => {
    if (select.classList.contains("hidden")) closeSheet();
    else refreshSlots();
  });
  refreshSlots();

  const map = byId("minimap");
  // Tapping the canvas changes its size. The separate × hides it at either size.
  const openMap = add(byId("minimap-body"), "button", "phone-map-toggle");
  openMap.type = "button";
  openMap.onclick = () => {
    openMap.setAttribute("aria-expanded", String(map.classList.toggle("phone-expanded")));
  };
  openMap.setAttribute("aria-expanded","false");
  const resetMap = () => {
    map.classList.remove("phone-expanded");
    openMap.setAttribute("aria-expanded","false");
  };
  cleanup.push(resetMap);
  byId("minimap-toggle").addEventListener("click", resetMap, {signal});
  observe(byId("hud"), {attributes:true, attributeFilter:["class"]}, () => {
    if (byId("hud").classList.contains("hidden")) resetMap();
  });

  const shortcuts = {
    "pb-exit":"back",
    "lobby-place":"pin", "lobby-friends":"heart", "lobby-town":"users",
    "lobby-switch":"swap", "lobby-options":"gear", "chat-toggle":"chat",
  };
  for (const [id, symbol] of Object.entries(shortcuts)) {
    const svg = icon(symbol);
    byId(id).prepend(svg);
    cleanup.push(() => svg.remove());
  }
  const send = button(byId("chat-form"), "phone-send", "send", () => byId("chat-form").requestSubmit());
  const chat = add(byId("chat-toggle"),"span","phone-chat-label");
  const swap = add(byId("lobby-switch"),"span","phone-switch-label");
  const updateProfile = () => { account.textContent = byId("pb-name").textContent; };
  observe(byId("pb-name"), {childList:true, characterData:true, subtree:true}, updateProfile);
  updateProfile();
  function translate() {
    const [saveText,manageText,options,prevLabel,nextLabel,closeLabel,chatText,swapText,mapText] = text();
    saveName.textContent = saveText;
    manageName.textContent = manageText;
    more.setAttribute("aria-label", options);
    previous.setAttribute("aria-label", prevLabel);
    next.setAttribute("aria-label", nextLabel);
    dismiss.setAttribute("aria-label", closeLabel);
    openMap.setAttribute("aria-label", mapText);
    chat.textContent = chatText;
    send.setAttribute("aria-label", ({zh:"送出", es:"Enviar", pt:"Enviar", ja:"送信"})[document.documentElement.lang.slice(0,2)] || "Send");
    swap.textContent = swapText;
  }
  translate();
  window.addEventListener("ro-lang", translate, {signal});

  const items = byId("runitems");
  const types = ["potion", "elixir", "blessing", "dish", "artifact", "lock"];
  const hint = add(byId("hud"), "div", "phone-hint");
  hint.hidden = true;
  const tip = byId("skill-tip");
  let activeSlot = null, expiry;
  function closeDetails() {
    clearTimeout(expiry);
    activeSlot = null;
    hint.hidden = true;
    tip.classList.add("hidden");
  }
  // The joystick consumes canvas taps before click. Leave same-slot toggles to the bar.
  document.addEventListener("pointerdown", event => {
    if (activeSlot && !activeSlot.contains(event.target)) closeDetails();
  }, {signal, capture:true, passive:true});
  function refreshItems() {
    if (activeSlot && !activeSlot.isConnected) closeDetails();
    items.querySelectorAll(".run-slot:not(.run-stats-btn)").forEach((slot,index) => {
      if (slot.classList.contains("pending")) return;
      if (slot.classList.contains("empty") && types[index]) slot.append(icon(types[index]));
    });
  }
  observe(items, {childList:true}, refreshItems);
  refreshItems();
  // Remember the slot, not its child image or level badge. The native hover
  // renderer still supplies the current stats, upgrades and positioning.
  const buffs = byId("buffs");
  for (const bar of [items, byId("skillbar"), buffs]) {
    bar.addEventListener("click", event => {
      const slot = event.target.closest("[data-skill],[data-item],[data-buff],.run-slot.empty:not(.pending)");
      if (!slot) {
        if (activeSlot) closeDetails();
        return;
      }
      // The default buff click would reopen a dismissed tip and start its own timer.
      if (bar === buffs) event.stopImmediatePropagation();
      const empty = slot.classList.contains("empty");
      const dismiss = slot === activeSlot && (empty ? !hint.hidden : !tip.classList.contains("hidden"));
      closeDetails();
      if (dismiss) return;
      if (empty) {
        hint.textContent = slot.title || text()[9];
        hint.hidden = false;
      } else {
        bar.onmouseover?.(event);
        if (tip.classList.contains("hidden")) return;
      }
      activeSlot = slot;
      expiry = setTimeout(closeDetails, empty ? 1750 : 3000);
    }, {signal, capture:true});
  }
  return () => {
    if (activeSlot) closeDetails();
    events.abort();
    for (const dispose of cleanup.reverse()) dispose();
    items.querySelectorAll(".phone-icon").forEach(el => el.remove());
  };
}

let unmount;
function syncPhone() {
  const shortSide = Math.min(screen.width, screen.height);
  const enabled = coarse.matches && shortSide > 0 && shortSide < 600;
  if (enabled === !!unmount) return;
  const styles = byId("phone-styles");
  if (enabled && styles) styles.replaceWith(styles.content);
  document.documentElement.classList.toggle("phone-ui", enabled);
  if (enabled) unmount = mountPhone();
  else {
    unmount();
    unmount = null;
  }
}

coarse.addEventListener("change", syncPhone);
screen.orientation?.addEventListener("change", syncPhone);
window.addEventListener("resize", syncPhone);
window.addEventListener("pageshow", syncPhone);
syncPhone();
