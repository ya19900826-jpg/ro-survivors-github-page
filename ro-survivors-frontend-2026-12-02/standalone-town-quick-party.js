import { uiText } from "./standalone-pt-br.js";
import {PARTY_DEFAULT_TRIP, PARTY_LIMIT, PARTY_STAGES, validatePartyTrip} from "./standalone-party-protocol.js";

// Quick party matches players who are in the south gate at the same time and
// picked the same map. It needs no room-service changes: seekers
// advertise their trip in town Presence, the earliest seeker leads, creates an
// ordinary room and sends ordinary direct invitations that seekers auto-accept.
export const QUICK_PARTY_WAIT = 30000;
export const QUICK_PARTY_PACE = 3;
export const QUICK_INVITE_RETRY = 12000;
export const QUICK_LEADER_PATIENCE = 15000;
const SEARCHING = "正在南門尋找選了相同地圖的隊友…";

// Players pick only the map. Keep Normal difficulty and override only battle pace.
export function quickPartyTrip(stage) {
  if (QUICK_PARTY_HIDDEN.has(stage)) return null;
  return validatePartyTrip({stage, diff: {...PARTY_DEFAULT_TRIP.diff, pace: QUICK_PARTY_PACE}});
}

// Maps quick party does not offer for now. Ordinary parties can still pick them.
export const QUICK_PARTY_HIDDEN = new Set(["sewer", "byalan", "prt_castle"]);
export const QUICK_PARTY_STAGES = Object.freeze(PARTY_STAGES.filter(stage => !QUICK_PARTY_HIDDEN.has(stage)));

// Only the fixed trip counts as a quick-party trip.
function fixedQuickTrip(trip) {
  const value = validatePartyTrip(trip), fixed = value && quickPartyTrip(value.stage);
  return fixed && JSON.stringify(fixed) === JSON.stringify(value) ? value : null;
}

export function quickPartyKey(trip) {
  const value = fixedQuickTrip(trip);
  return value ? JSON.stringify(value) : null;
}

// Presence value: {trip, at}. Anything else is ignored, so older clients and
// malformed peers simply never match.
export function validQuickSeek(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const trip = fixedQuickTrip(value.trip);
  if (!trip || !Number.isSafeInteger(value.at) || value.at < 0) return null;
  return {trip, key: JSON.stringify(trip), at: value.at};
}

// Party connections whose battle quick party started. The module outlives one
// south-gate visit, so the visit after the battle can tell the party was a
// one-off match and break it up instead of keeping it like an ordinary party.
const quickClients = new WeakSet();
export function markQuickPartyClient(client) { if (client && typeof client === "object") quickClients.add(client); }
export function isQuickPartyClient(client) { return !!client && typeof client === "object" && quickClients.has(client); }

// Everyone computes the same order from the same Presence snapshot.
export function quickLeader(entries) {
  return [...entries].sort((a, b) => a.at - b.at || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))[0] ?? null;
}

export function createQuickParty({ myId, getNetwork, getParty, canStart = () => null, stageName = () => uiText("遠征地圖"),
  system = () => {}, onPresence = () => {}, onSeeking = () => {}, invite = async () => false, root = null, now = Date.now,
  every = (run, ms) => setInterval(run, ms), stopEvery = timer => clearInterval(timer) }) {
  let seek = null, destroyed = false, creating = false, joining = false, inRoom = false;
  let pairSince = 0, waitingFor = null, waitingSince = 0, aloneSince = 0, advertised = false, lastText = "";
  const invited = new Map(), skippedLeaders = new Set();

  const panel = root ? document.createElement("aside") : null;
  let line = null, cancelButton = null;
  if (panel) {
    panel.id = "town-quick-party"; panel.className = "ro-window"; panel.hidden = true;
    panel.setAttribute("aria-label", uiText("快速組隊"));
    const title = document.createElement("div"); title.className = "ro-title"; title.textContent = uiText("快速組隊（{0}x）", QUICK_PARTY_PACE);
    const body = document.createElement("div"); body.className = "qp-body";
    line = document.createElement("p"); line.setAttribute("role", "status");
    cancelButton = document.createElement("button");
    cancelButton.type = "button"; cancelButton.className = "ro-btn small"; cancelButton.textContent = uiText("取消");
    cancelButton.dataset.quickParty = "cancel";
    cancelButton.onclick = () => cancel(true);
    body.append(line, cancelButton); panel.append(title, body); root.append(panel);
    panel.addEventListener("pointerdown", event => event.stopPropagation());
    panel.addEventListener("keydown", event => event.stopPropagation());
  }

  const tripName = () => { try { return stageName(seek.trip.stage) || uiText("遠征地圖"); } catch { return uiText("遠征地圖"); } };
  const isQuickRoom = room => !!room && room.mode !== "pvp" && !room.quickQueue && room.phase === "lobby" && quickPartyKey(room.trip) === seek?.key;
  function seekers(network) {
    const list = [];
    for (const peer of network?.peers?.() ?? []) {
      if (peer.quick?.key === seek.key && !skippedLeaders.has(peer.id)) list.push({id: peer.id, name: peer.name, at: peer.quick.at});
    }
    return list;
  }
  function presence() {
    if (!seek || destroyed) return undefined;
    const party = getParty(), room = party?.room;
    if (!room) return {trip: seek.trip, at: seek.at};
    // Only a quick-room leader with space keeps advertising, so newcomers find it.
    if (isQuickRoom(room) && room.leader === party.me && room.members.length < PARTY_LIMIT) return {trip: seek.trip, at: seek.at};
    return undefined;
  }
  function syncPresence() {
    const next = !!presence();
    if (next === advertised) return;
    advertised = next; onPresence();
  }
  function show(text) {
    const next = seek ? text : "";
    if (panel) {
      panel.hidden = !seek;
      if (next !== lastText) line.textContent = next;
    }
    lastText = next;
  }
  function notifySeeking() { try { onSeeking(!!seek); } catch {} }
  function finish(message) {
    const was = !!seek;
    seek = null; creating = false; joining = false; inRoom = false; pairSince = 0; waitingFor = null; aloneSince = 0;
    invited.clear(); skippedLeaders.clear(); lastText = "";
    syncPresence(); show("");
    if (was) notifySeeking();
    if (message) system(message);
  }
  function start(trip) {
    if (destroyed) return uiText("南門已關閉。");
    // Whatever settings the caller passed, match on the map alone.
    const value = quickPartyTrip(trip?.stage);
    if (!value) return uiText("這個地圖目前不開放快速組隊。");
    const party = getParty();
    if (!party) return uiText("組隊功能正在準備，請稍後再試。");
    if (party.room) return uiText("你目前已有隊伍，請先離開隊伍再快速組隊。");
    let blocked = null; try { blocked = canStart(value); } catch { blocked = uiText("目前無法組隊。"); }
    if (blocked) return blocked;
    seek = {trip: value, key: JSON.stringify(value), at: now()};
    invited.clear(); skippedLeaders.clear(); pairSince = 0; waitingFor = null; aloneSince = 0; lastText = ""; inRoom = false;
    notifySeeking();
    system(uiText("開始快速組隊：{0}（一般難度・{1}x）。正在南門尋找選了相同地圖的隊友。", tripName(), value.diff.pace));
    syncPresence(); tick();
    return null;
  }
  function cancel(byPlayer = false) {
    if (!seek) return false;
    const party = getParty(), room = party?.room;
    if (byPlayer && isQuickRoom(room)) party.leave();
    finish(byPlayer ? uiText("已取消快速組隊。") : null);
    return true;
  }
  // A quick invitation is accepted silently when it matches what we look for.
  // A seeker who already opened a room alone gives way to an earlier leader.
  function wants(key, invitation) {
    if (!seek || destroyed || joining || key !== seek.key) return false;
    const party = getParty(), room = party?.room;
    if (!party || party.working) return false;
    if (room) {
      if (!isQuickRoom(room) || room.members.length > 1 || room.leader !== party.me) return false;
      const theirs = getNetwork()?.peer?.(invitation.id)?.quick;
      if (!theirs || quickLeader([{id: invitation.id, at: theirs.at}, {id: myId, at: seek.at}]).id !== invitation.id) return false;
    }
    return true;
  }
  async function accept(code, invitation) {
    if (!wants(seek?.key, invitation)) return false;
    joining = true;
    try {
      const party = getParty();
      // Giving up our own one-person room is part of matching, not leaving.
      if (party.room) { party.leave(); inRoom = false; }
      const joined = await party.joinInvitation(code, {quiet: true});
      if (joined && seek) system(uiText("已透過快速組隊加入 {0} 的隊伍。", invitation.name));
      return joined;
    } finally { joining = false; tick(); }
  }
  function tick() {
    if (destroyed || !seek) return;
    const network = getNetwork(), party = getParty();
    if (!party) return show(uiText("組隊功能正在準備…"));
    const room = party.room;
    if (room && room.phase !== "lobby") { finish(null); return; }
    if (room && !isQuickRoom(room)) { finish(uiText("隊伍設定已變更，快速組隊結束。")); return; }
    syncPresence();
    if (!network?.online) return show(uiText("南門連線中，連上後會開始尋找隊友…"));
    if (!room) {
      pairSince = 0;
      if (creating || joining || party.working) return show(uiText("正在加入隊伍…"));
      // Leaving the matched party (party window 退出) ends quick party.
      if (inRoom) { finish(uiText("已離開隊伍，快速組隊結束。")); return; }
      const others = seekers(network), leader = quickLeader([...others, {id: myId, at: seek.at}]);
      // Nobody holds a party while searching alone: the room opens only once
      // someone else is looking for the same trip.
      if (!others.length) return show(uiText(SEARCHING));
      if (leader.id === myId) {
        creating = true;
        void party.ensureRoom(seek.trip).catch(() => null).then(created => {
          creating = false;
          if (!created && seek) system(uiText("無法建立隊伍，稍後會再試一次。"));
          tick();
        });
        return show(uiText("正在建立隊伍…"));
      }
      // Wait for the leader's invitation; skip a leader that never sends one.
      if (waitingFor !== leader.id) { waitingFor = leader.id; waitingSince = now(); }
      else if (now() - waitingSince > QUICK_LEADER_PATIENCE) { skippedLeaders.add(leader.id); waitingFor = null; }
      // The leader's invitation is sent and accepted automatically; nobody presses anything.
      return show(uiText("找到 {0} 位也在找隊伍的玩家，正在自動組隊…", others.length));
    }
    inRoom = true;
    const me = room.members.find(member => member.mid === party.me);
    if (me && !me.ready && party.canReady) party.setReady(true);
    const count = room.members.length, label = `（${count}/${PARTY_LIMIT}）`;
    // Members run the same 30-second clock from when they see two people in
    // the room, so they can tell how long until the leader leaves.
    if (count < 2) pairSince = 0;
    else if (!pairSince) pairSince = now();
    const left = pairSince ? Math.max(0, Math.ceil((QUICK_PARTY_WAIT - (now() - pairSince)) / 1000)) : 0;
    if (room.leader !== party.me) {
      if (count >= PARTY_LIMIT) return show(uiText("隊伍已滿{0}，即將出發…", label));
      return show(left > 0 ? uiText("已加入隊伍{0}，{1} 秒內沒有人加入就出發。", label, left) : uiText("已加入隊伍{0}，等待出發…", label));
    }
    // Invite the earliest seekers into the free slots; a pending invitation
    // holds its slot until it is retried.
    const members = new Set(room.members.map(member => member.name));
    let slots = PARTY_LIMIT - count;
    for (const peer of seekers(network).sort((a, b) => a.at - b.at)) {
      if (slots <= 0) break;
      if (members.has(peer.name)) continue;
      slots--;
      if (now() - (invited.get(peer.id) ?? -Infinity) < QUICK_INVITE_RETRY) continue;
      invited.set(peer.id, now());
      void invite(peer.id, seek.key, room);
    }
    if (count < 2) {
      // Everyone we matched with left or cancelled: give the room back and
      // keep searching, after a grace period for invitations in flight.
      if (seekers(network).length) { aloneSince = 0; return show(uiText("找到隊友，正在自動組隊…")); }
      if (!aloneSince) aloneSince = now();
      if (now() - aloneSince < QUICK_INVITE_RETRY) return show(uiText("找到隊友，正在自動組隊…"));
      aloneSince = 0; inRoom = false; invited.clear(); party.leave();
      return show(uiText(SEARCHING));
    }
    aloneSince = 0;
    const allReady = room.members.every(member => member.online && member.ready);
    if (allReady && (count >= PARTY_LIMIT || left === 0)) {
      if (party.start()) return show(uiText("隊伍{0}出發！", label));
    }
    if (count >= PARTY_LIMIT) return show(uiText("隊伍已滿{0}，等待全員準備後出發…", label));
    return show(left > 0 ? uiText("已有 {0} 人{1}，{2} 秒內沒有人加入就出發。", count, label, left) : uiText("已有 {0} 人{1}，等待全員準備後出發…", count, label));
  }
  const timer = every(tick, 1000);
  return {
    start, cancel, wants, accept, tick, presence,
    // Whether a starting room is the one this search matched.
    owns(room) { return !!seek && !destroyed && !!room && room.mode !== "pvp" && !room.quickQueue && quickPartyKey(room.trip) === seek.key; },
    get seeking() { return !!seek; },
    get key() { return seek?.key ?? null; },
    get status() { return lastText; },
    destroy() { destroyed = true; stopEvery(timer); seek = null; panel?.remove(); },
  };
}
