import { uiText } from "./standalone-pt-br.js";
// South Gate NPCs use the original service panels. Like the captain, they
// are local map scenery, never Presence participants.

// The city gate's four-cell passage is centred 4.5 collision cells west of
// the spawn.
export const TOWN_GATE_DX = -4.5;

// Like the fountain plaza, the NPCs stand in two mirrored arcs, here flanking
// the path from the gate: x is cells from the gate's centre line, y is cells
// from the spawn row (the gate is at -24). Each side keeps its Prontera
// company: captain, smith, jeweler, vendor and armory on the east; chronicle,
// petkeeper, stylist, presets and librarian on the west. The arcs start below
// the guard house and the trees beside the gate, leaving the gate path open;
// players arrive between them, as at the fountain. dir faces the path.
// The special dungeon NPC stands against the wall behind the festival host.
// Offset it to the east so the host's label clears its sprite. Santa (the Snow
// Festival) stands to the host's right, as in the fountain plaza.
export const TOWN_PLAZA_LAYOUT = Object.freeze({
  event: { x: 9, y: -23, dir: 0 },
  festival: { x: 7, y: -18, dir: 1 },
  xmas: { x: 12, y: -18, dir: 1 },
  chronicle: { x: -4, y: -15, dir: 7 },
  captain: { x: 4, y: -15, dir: 0 },
  petkeeper: { x: -9, y: -14, dir: 7 },
  smith: { x: 9, y: -14, dir: 1 },
  stylist: { x: -11, y: -9, dir: 6 },
  jeweler: { x: 11, y: -9, dir: 2 },
  presets: { x: -9, y: -4, dir: 5 },
  vendor: { x: 9, y: -4, dir: 3 },
  librarian: { x: -4, y: -1, dir: 5 },
  armory: { x: 4, y: -1, dir: 3 },
  postman: { x: 10, y: 1.5, dir: 3 },
});
export const TOWN_SERVICE_LAYOUT = Object.freeze(Object.fromEntries(
  Object.entries(TOWN_PLAZA_LAYOUT).filter(([id]) => id !== "captain")));

export function townPlazaPosition(area, id) {
  const slot = TOWN_PLAZA_LAYOUT[id];
  if (!slot) return null;
  return area.nearest(area.spawn.x + area.cellSize * (TOWN_GATE_DX + slot.x), area.spawn.y + area.cellSize * slot.y);
}

// Players arrive on the gate path in the middle of the plaza, spread over a
// few cells so a crowd does not stack on one point. Every arrival point is
// out of talking range of every NPC.
export const TOWN_ARRIVAL = Object.freeze({ x: 0, y: -8.5, spreadX: 4, spreadY: 2 });
// The lobby offers to talk with an NPC within 170 px: 5.3 collision cells.
export const TOWN_TALK_RANGE = 170 / 32;
export function townArrivalPoint(area, random = Math.random) {
  const { x, y, spreadX, spreadY } = TOWN_ARRIVAL;
  return area.nearest(area.spawn.x + area.cellSize * (TOWN_GATE_DX + x + (random() - 0.5) * spreadX),
    area.spawn.y + area.cellSize * (y + (random() - 0.5) * spreadY));
}

export function townServicePosition(area, id) {
  return TOWN_SERVICE_LAYOUT[id] ? townPlazaPosition(area, id) : null;
}

export function soloLaunchBlock(party) {
  if (party?.working) return uiText("正在處理組隊或出發，請稍候。");
  if (party?.room) return uiText("請先離開目前隊伍，再進行單人遠征。");
  return null;
}

// A solo battle from the south gate leaves the player's party first, only
// after they agree; teammates do not follow. launch(guard) receives a guard
// that re-checks the party right before the battle starts. Returns "working",
// "room" (the consent dialog is open) or "ready" (launch was called).
export function requestSoloLaunch({ getParty, showDialog, title, launch, npcTitle = title, closeLabel = uiText("確定"),
  leaveLabel = uiText("離隊並出發"), stayLabel = uiText("留在隊伍"), onStay, text = `<p>${uiText("你目前已有隊伍。單人出發需要先離隊，隊友不會跟隨出發。")}</p>` }) {
  const party = getParty();
  const guard = () => soloLaunchBlock(getParty());
  if (party?.working) { showDialog(npcTitle, `<p>${uiText("正在處理組隊或出發，請稍候再試。")}</p>`, [{ label: closeLabel }]); return "working"; }
  if (party?.room) {
    showDialog(title, text, [
      { label: stayLabel, ...onStay ? { run: onStay } : {} },
      { label: leaveLabel, primary: true, run: () => {
        if (party.leave()) launch(guard);
        else showDialog(npcTitle, `<p>${uiText("隊伍正在出發，請稍候。")}</p>`, [{ label: uiText("確定") }]);
      } },
    ]);
    return "room";
  }
  launch(guard);
  return "ready";
}

// Each service opens with open(context); context.solo(title, launch) runs
// requestSoloLaunch for the NPCs that start a battle.
export function mountTownServices({ lobby, area, services, context = {} }) {
  let destroyed = false;
  const mounted = [];
  const stop = () => { lobby.keys.clear(); lobby.movePath = null; lobby.talkTo = null; lobby.closeMenu(); };
  for (const service of services ?? []) {
    const position = townServicePosition(area, service.id);
    if (!position || lobby.npcs.some(npc => npc.id === service.id)) continue;
    const talk = () => { if (!destroyed) { stop(); service.open(context); } };
    const x = position.x - lobby.center.x, y = position.y - lobby.center.y, dir = TOWN_SERVICE_LAYOUT[service.id].dir;
    // An NPC dressed as a player character (Ms008) comes with its loaded parts.
    if (service.avatar) {
      if (service.avatar.parts) lobby.addAvatarNpc(service.id, service.avatar.classDef, service.avatar.parts, service.name, service.action, x, y, dir, talk);
    } else lobby.addNpc(service.id, service.sheet, service.name, service.action, x, y, dir, talk);
    const npc = lobby.npcs.find(value => value.id === service.id);
    // A sprite sheet or look that failed to load leaves that service out.
    if (!npc) continue;
    const choose = event => {
      if (event.type === "keydown" && !["Enter", " "].includes(event.key)) return;
      event.preventDefault(); event.stopPropagation(); lobby.moveTo(npc.x, npc.y);
    };
    npc.label.classList.add("town-service-name");
    npc.label.dataset.townService = service.id;
    npc.label.setAttribute("role", "button");
    npc.label.setAttribute("tabindex", "0");
    npc.label.setAttribute("aria-label", service.action);
    npc.label.addEventListener("click", choose);
    npc.label.addEventListener("keydown", choose);
    mounted.push({ service, npc, choose });
  }
  function refresh() {
    if (destroyed) return;
    for (const { service } of mounted) if (service.alert) lobby.setNpcAlert(service.id, !!service.alert());
  }
  refresh();
  return {
    ids: mounted.map(({ service }) => service.id),
    refresh,
    destroy() {
      destroyed = true;
      for (const { service, npc, choose } of mounted) {
        service.destroy?.();
        npc.label.removeEventListener("click", choose);
        npc.label.removeEventListener("keydown", choose);
      }
    },
  };
}
