import {pvpRoomLimit,pvpFormat,pvpRulesName} from "./standalone-pvp-protocol.js";
import {PARTY_LIMIT} from "./standalone-party-protocol.js";

export const PARTY_WINDOW_STORAGE = "ro-survivors.party-window.v1";

function readCollapsed() {
  try { return JSON.parse(localStorage.getItem(PARTY_WINDOW_STORAGE) ?? "{}").collapsed === true; }
  catch { return false; }
}
function saveCollapsed(collapsed) {
  try { localStorage.setItem(PARTY_WINDOW_STORAGE, JSON.stringify({collapsed})); } catch {}
}

// Classic party window for the south gate: members, leader and readiness at a
// glance, collapsible to its title bar. Battle keeps its own teammate frame.
export function mountPartyWindow({root, jobName = () => "", stageName = () => "", onOpen = () => {}, onReady = null, onRejoin = null, onLeave = null, guard = () => {}, chat = () => document.getElementById("lobby-chat")}) {
  const narrow = typeof window.matchMedia === "function" ? window.matchMedia("(max-width: 600px)") : null;
  let collapsed = readCollapsed(), state = {room:null, me:null, connection:"online", canReady:false, canRejoin:false};
  const panel = document.createElement("aside");
  panel.id = "town-party-window"; panel.className = "ro-window"; panel.hidden = true;
  panel.setAttribute("aria-label", "隊伍成員");
  const title = document.createElement("div"); title.className = "ro-title";
  const heading = document.createElement("span"); heading.className = "pw-heading";
  const toggle = document.createElement("button");
  toggle.type = "button"; toggle.className = "pw-toggle"; toggle.setAttribute("aria-controls", "town-party-window-body");
  title.append(heading, toggle);
  const body = document.createElement("div"); body.id = "town-party-window-body"; body.className = "pw-body";
  const list = document.createElement("ul"); list.className = "pw-members";
  const footer = document.createElement("div"); footer.className = "pw-footer";
  const trip = document.createElement("span"); trip.className = "pw-trip";
  const open = document.createElement("button");
  open.type = "button"; open.className = "ro-btn small"; open.textContent = "組隊選單"; open.dataset.partyWindow = "open";
  const actions = document.createElement("div"); actions.className = "pw-actions";
  const leave = document.createElement("button");
  leave.type = "button"; leave.className = "ro-btn small pw-leave"; leave.dataset.partyWindow = "leave";
  // Only while teammates are still at the shared world boss.
  const rejoin = document.createElement("button");
  rejoin.type = "button"; rejoin.className = "ro-btn small pw-rejoin"; rejoin.textContent = "回到隊友身邊"; rejoin.dataset.partyWindow = "rejoin"; rejoin.hidden = true;
  rejoin.onclick = () => { try { onRejoin?.(); } catch {} };
  if (typeof onLeave === "function") actions.append(leave);
  actions.append(open);
  footer.append(trip, rejoin, actions); body.append(list, footer); panel.append(title, body); root.append(panel);

  // Clicks on the window must not walk the character or reach the map.
  panel.addEventListener("pointerdown", event => { guard(); event.stopPropagation(); });
  panel.addEventListener("keydown", event => event.stopPropagation());
  toggle.onclick = () => { collapsed = !collapsed; saveCollapsed(collapsed); render(); };
  // The whole title bar is the toggle's hit area, so the phone chip opens with one tap anywhere.
  title.addEventListener("click", event => { if (!toggle.contains(event.target)) toggle.click(); });
  open.onclick = () => onOpen();
  // Leaving takes two taps: the first arms it for a few seconds.
  let armed = 0;
  function disarm() { clearTimeout(armed); armed = 0; leave.classList.remove("armed"); leave.textContent = "退出"; leave.setAttribute("aria-label", "退出隊伍"); }
  leave.onclick = () => {
    if (!armed) { leave.classList.add("armed"); leave.textContent = "確定退出？"; leave.setAttribute("aria-label", "再按一次退出隊伍"); armed = setTimeout(disarm, 4000); return; }
    disarm();
    try { onLeave(); } catch {}
  };
  disarm();

  const text = value => { try { return String(value ?? ""); } catch { return ""; } };
  function memberRow(member, room) {
    const row = document.createElement("li");
    row.className = "pw-member"; row.dataset.mid = String(member.mid);
    row.classList.toggle("is-me", member.mid === state.me);
    row.classList.toggle("offline", !member.online);
    const leader = document.createElement("span"); leader.className = "pw-leader";
    if (member.mid === room.leader) { leader.textContent = "★"; leader.title = "隊長"; leader.setAttribute("aria-label", "隊長"); }
    else leader.setAttribute("aria-hidden", "true");
    const name = document.createElement("span"); name.className = "pw-name"; name.textContent = `${room.mode==="pvp"?`[${member.team===0?"A":"B"}] `:""}${member.name}`;
    if (member.mid === state.me) { const me = document.createElement("small"); me.textContent = "（你）"; name.append(me); }
    const job = document.createElement("span"); job.className = "pw-job";
    try { job.textContent = text(jobName(member.look)); } catch { job.textContent = ""; }
    const key = !member.online ? "offline" : member.hunting ? "hunting" : member.ready ? "ready" : "waiting";
    // Your own chip is the ready toggle, so you can ready up without the menu.
    const mine = member.mid === state.me && member.online && typeof onReady === "function";
    const status = document.createElement(mine ? "button" : "span"); status.className = "pw-state";
    status.dataset.state = key;
    status.textContent = {offline:"重新連線中", hunting:"討伐中", ready:"已準備", waiting:"未準備"}[key];
    if (mine) {
      status.type = "button"; status.classList.add("pw-ready"); status.dataset.partyWindow = "ready";
      status.textContent = member.ready ? "已準備 ✓" : "準備";
      status.setAttribute("aria-pressed", String(!!member.ready));
      status.setAttribute("aria-label", member.ready ? "已準備，按一下取消準備" : "準備");
      status.title = member.ready ? "取消準備" : "準備";
      status.disabled = !state.canReady;
      status.onclick = () => { try { onReady(); } catch {} };
    }
    row.append(leader, name, job, status);
    return row;
  }
  function render() {
    const room = state.room;
    panel.hidden = !room;
    panel.classList.toggle("collapsed", collapsed);
    body.hidden = collapsed;
    toggle.textContent = collapsed ? "□" : "＿";
    toggle.setAttribute("aria-expanded", String(!collapsed));
    toggle.setAttribute("aria-label", collapsed ? "展開組隊視窗" : "縮小組隊視窗");
    toggle.title = collapsed ? "展開" : "縮小";
    if (!room) { disarm(); return; }
    const members = room.members ?? [],limit=room.mode==="pvp"?pvpRoomLimit(room):PARTY_LIMIT,label=room.mode==="pvp"?"PVP":"組隊";
    const ready = members.filter(member => member.online && member.ready).length;
    // The phone chip is only as wide as the minimap, so it shows readiness alone.
    heading.textContent = room.quickQueue ? `${room.quickQueue.teamSize} vs ${room.quickQueue.teamSize} 配對中` : collapsed && members.length > 1
      ? narrow?.matches === true ? `${label}準備 ${ready}/${members.length}` : `${label} ${members.length}/${limit}・準備 ${ready}/${members.length}`
      : `${label} ${members.length}/${limit}`;
    const refocus = document.activeElement?.dataset?.partyWindow === "ready" && panel.contains(document.activeElement);
    list.replaceChildren(...members.map(member => memberRow(member, room)));
    if (refocus) list.querySelector('[data-party-window="ready"]:not(:disabled)')?.focus();
    rejoin.hidden = !onRejoin || !state.canRejoin;
    let place = "";
    const target = state.proposedTrip ?? room.trip;
    try { place = text(stageName(target?.stage)); } catch {}
    const destinationLabel = state.proposedTrip ? "確認中" : "目的地";
    trip.textContent = room.quickQueue?"快速對戰・保持原隊伍配對中":room.mode==="pvp"?`${pvpFormat(room)} ${pvpRulesName(room)}`:state.connection !== "online" ? "正在連線戰鬥服務…" : place ? `${destinationLabel}：${target.diff?.pace ?? 1}× ${place}` : "";
    if(room.warWaiting){
      heading.textContent="公會戰等候中";
      trip.textContent="請至公會情報組隊進場";
    }
    panel.dataset.connection = state.connection;
    schedule();
  }

  // The open chat moves between layouts (bottom bar on phones, top strip on
  // touch landscape), so place the window beside it in the space left free by
  // the top-right controls, and cap its height so the body scrolls instead of
  // leaving the viewport. Phones dock it under the minimap instead of the
  // bottom right, keeping the bottom row free for the NPC talk prompt
  // (bottom centre) and the chat toggle.
  const GAP = 8, PROMPT_CLEARANCE = 140;
  let frame = 0, watched = null;
  const observer = typeof ResizeObserver === "function" ? new ResizeObserver(() => schedule()) : null;
  const classes = new MutationObserver(() => schedule());
  function schedule() { if (!frame) frame = requestAnimationFrame(() => { frame = 0; layout(); }); }
  function watch(node) {
    if (node === watched) return;
    observer?.disconnect(); classes.disconnect(); watched = node;
    if (node) { observer?.observe(node); classes.observe(node, {attributes:true, attributeFilter:["class", "style", "hidden"]}); }
  }
  function layout() {
    if (panel.hidden) return;
    panel.style.top = panel.style.bottom = panel.style.maxHeight = "";
    const compact = narrow?.matches === true;
    panel.classList.toggle("compact", compact);
    const height = window.innerHeight, box = panel.getBoundingClientRect();
    const across = rect => rect.width > 0 && rect.height > 0 && rect.left < box.right && rect.right > box.left;
    let top = GAP;
    for (const node of root.querySelectorAll(".town-heading, .town-actions, .town-minimap, #town-quick")) {
      const rect = node.getBoundingClientRect();
      if (across(rect) && rect.top < height / 2) top = Math.max(top, rect.bottom + GAP);
    }
    let bottom = compact ? height - (height > 500 ? PROMPT_CLEARANCE : GAP) : box.bottom;
    const node = chat(); watch(node);
    const open = node && !node.classList.contains("collapsed") ? node.getBoundingClientRect() : null;
    if (open && across(open) && open.top < bottom && open.bottom > top) {
      if (bottom - open.bottom - GAP >= open.top - GAP - top) top = Math.max(top, open.bottom + GAP);
      else { bottom = open.top - GAP; if (!compact) panel.style.bottom = `${Math.max(0, height - bottom)}px`; }
    }
    if (compact) { panel.style.top = `${top}px`; panel.style.bottom = "auto"; }
    panel.style.maxHeight = `${Math.max(36, Math.floor(bottom - top))}px`;
  }
  window.addEventListener("resize", schedule);
  narrow?.addEventListener?.("change", render);
  window.visualViewport?.addEventListener("resize", schedule);
  return Object.freeze({
    update(next) { state = {...state, ...next}; render(); },
    get collapsed() { return collapsed; },
    destroy() {
      cancelAnimationFrame(frame); clearTimeout(armed); observer?.disconnect(); classes.disconnect();
      window.removeEventListener("resize", schedule); narrow?.removeEventListener?.("change", render); window.visualViewport?.removeEventListener("resize", schedule);
      panel.remove();
    },
  });
}
