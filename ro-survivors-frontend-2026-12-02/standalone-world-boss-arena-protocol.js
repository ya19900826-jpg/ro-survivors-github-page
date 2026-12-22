// The shared world boss map: up to ARENA_CAP players fight the same Maya.
// Shared by the browser (standalone-world-boss-arena.js) and the battle service
// (server/world-boss-arena.mjs). The service owns her position, target, skills
// and bar; every browser draws the same casts from their seed. Hunt points still
// travel in the normal reports (standalone-world-boss-protocol.js).
// Design: docs/world-boss-design.md.

export const ARENA_PROTOCOL = 1;
export const ARENA_CAP = 100;
export const ARENA_TICK_MS = 100;
// Players sent on every tick they move; everyone else is refreshed at 2 Hz.
export const ARENA_NEAR = 40;
export const ARENA_NEAR_RANGE = 1400;
export const ARENA_REFRESH_TICKS = 5;
// Browsers send their position at most this often, and at least once a second.
export const ARENA_INPUT_MS = 100;
export const ARENA_IDLE_INPUT_MS = 1000;
export const ARENA_MAX_ACTS = 4;
// Heals and buffs for the player's own party, sent together at most this often.
export const ARENA_HELP_MS = 200;
export const ARENA_MAX_HELP = 8;
// PARTY_HEAL_RANGE. That file is not on the battle service, so a test compares them.
export const ARENA_HELP_RANGE = 520;

// Collision cells of anthell02. Maya never leaves the central chamber, so nobody
// can drag her down a tunnel, away from the other players.
export const ARENA_CELL = 32;
export const ARENA_MAP = Object.freeze({ name: "anthell02", w: 300, h: 300 });
export const ARENA_HOME = Object.freeze([162, 135]);
export const ARENA_CHAMBER = Object.freeze({ x0: 116, y0: 112, x1: 178, y1: 156 });

// Maya's skills, by their position in the game's own skill list. cd, range, secs
// and at are game seconds. A test compares cd and range with the game.
export const ARENA_SKILLS = Object.freeze([
  { cd: 6, range: 260, phase: 1, secs: 1.25 },              // jaws
  { cd: 11, range: 650, phase: 1, secs: .9, spread: true }, // tremor
  { cd: 14, range: 650, phase: 1, secs: 3.45, burst: { aimAt: 1.8, landAt: 2.9 } }, // underground assault
  { cd: 18, range: 700, phase: 1, secs: .8 },               // soldiers
  { cd: 20, range: 700, phase: 2, secs: .8 },               // eggs
  { cd: 9, range: 700, phase: 3, secs: 1.5, charge: 640 },  // charge
].map(Object.freeze));
// One tremor for every this many fighters, so a crowd cannot ignore her.
export const ARENA_PLAYERS_PER_TREMOR = 15;
export const ARENA_MAX_TREMORS = 6;

// Her bar holds one solo bar for each player who is dealing damage, and breaking
// it pays each of them the solo bonus for the part they broke.
export const ARENA_BONUS_SHARE = .2;

// Player states in frames and inputs. BUSY is a paused game: she leaves that
// player alone. Choosing a card is ALIVE, because the fight goes on meanwhile.
export const ARENA_ALIVE = 0, ARENA_DEAD = 1, ARENA_BUSY = 2;
const FRAME = 1, INPUT = 2, HEADER = 14, ROW = 7, INPUT_BYTES = 11;
export const ARENA_NO_TARGET = 255;

const u16 = n => Math.max(0, Math.min(65535, Math.round(n) || 0));
const share16 = n => u16(Math.max(0, Math.min(1, n)) * 65535);
const status = (face, state) => (face & 7) | (state & 3) << 3;

// rows: iterable of {slot, x, y, face, state, hp} with hp as a share of 1.
export function encodeArenaFrame({ x, y, bar, share, phase, hidden, active, target = ARENA_NO_TARGET, players, rows }) {
  const list = Array.isArray(rows) ? rows : [...rows], view = new DataView(new ArrayBuffer(HEADER + ROW * list.length));
  view.setUint8(0, FRAME);
  view.setUint8(1, (phase & 3) | (hidden ? 4 : 0) | (active ? 8 : 0));
  view.setUint16(2, u16(x)); view.setUint16(4, u16(y));
  view.setUint16(6, share16(bar)); view.setUint16(8, share16(share));
  view.setUint8(10, target); view.setUint8(11, players); view.setUint16(12, list.length);
  let at = HEADER;
  for (const row of list) {
    view.setUint8(at, row.slot);
    view.setUint16(at + 1, u16(row.x)); view.setUint16(at + 3, u16(row.y));
    view.setUint8(at + 5, status(row.face, row.state));
    view.setUint8(at + 6, Math.round(Math.max(0, Math.min(1, row.hp)) * 255));
    at += ROW;
  }
  return new Uint8Array(view.buffer);
}

const viewOf = data => data instanceof ArrayBuffer ? new DataView(data) : new DataView(data.buffer, data.byteOffset, data.byteLength);

export function decodeArenaFrame(data) {
  const view = viewOf(data);
  if (view.byteLength < HEADER || view.getUint8(0) !== FRAME) return null;
  const count = view.getUint16(12), flags = view.getUint8(1);
  if (view.byteLength !== HEADER + count * ROW) return null;
  const rows = [];
  for (let i = 0, at = HEADER; i < count; i++, at += ROW) {
    const bits = view.getUint8(at + 5);
    rows.push({ slot: view.getUint8(at), x: view.getUint16(at + 1), y: view.getUint16(at + 3),
      face: bits & 7, state: bits >> 3 & 3, hp: view.getUint8(at + 6) / 255 });
  }
  return { phase: flags & 3, hidden: !!(flags & 4), active: !!(flags & 8), x: view.getUint16(2), y: view.getUint16(4),
    bar: view.getUint16(6) / 65535, share: view.getUint16(8) / 65535, target: view.getUint8(10), players: view.getUint8(11), rows };
}

// points: total hunt points dealt on this connection, without bonuses.
export function encodeArenaInput({ x, y, face, state, hp, points }) {
  const view = new DataView(new ArrayBuffer(INPUT_BYTES));
  view.setUint8(0, INPUT);
  view.setUint16(1, u16(x)); view.setUint16(3, u16(y));
  view.setUint8(5, status(face, state));
  view.setUint8(6, Math.round(Math.max(0, Math.min(1, hp)) * 255));
  view.setUint32(7, Math.min(0xffffffff, Math.floor(points * 10)));
  return new Uint8Array(view.buffer);
}

export function decodeArenaInput(data) {
  const view = viewOf(data);
  if (view.byteLength !== INPUT_BYTES || view.getUint8(0) !== INPUT) return null;
  const bits = view.getUint8(5), state = bits >> 3 & 3;
  if (state > ARENA_BUSY) return null;
  return { x: view.getUint16(1), y: view.getUint16(3), face: bits & 7, state, hp: view.getUint8(6) / 255, points: view.getUint32(7) / 10 };
}

// One skill another player used, for its visual effect only:
// [skill, level, shot] with shot "m" (at Maya), [x, y, r] (ground), a radius
// around the player, or 0 for the swing alone (their ants are not on this screen).
export function validArenaAct(act) {
  if (!Array.isArray(act) || act.length !== 3) return null;
  const [skill, level, shot] = act;
  if (typeof skill !== "string" || !/^[a-z0-9_@]{1,40}$/i.test(skill) || !Number.isInteger(level) || level < 1 || level > 20) return null;
  if (shot === "m" || Number.isInteger(shot) && shot >= 0 && shot <= 1000) return [skill, level, shot];
  if (!Array.isArray(shot) || shot.length !== 3 || !shot.every(n => Number.isInteger(n) && n >= 0 && n <= 65535)) return null;
  return [skill, level, [shot[0], shot[1], Math.min(shot[2], 1000)]];
}

// One heal or buff for the sender's party, as the game shares it in a normal
// party battle (standalone-party-healing.js). Each receiver applies it to their
// own character, so the amounts are limited here. Returns a clean copy or null.
const HELP_BUFFS = new Set(["blessing", "castHaste", "haste", "regen"]), HELP_BONUS = 3, HELP_AMOUNT = 1e9, HELP_SECS = 120;
const amount = n => typeof n === "number" && n > 0 && n <= HELP_AMOUNT;
export function validArenaHelp(help) {
  if (!help || typeof help !== "object" || Array.isArray(help) || typeof help.src !== "string" || !/^[a-z][a-z0-9_]{0,39}$/.test(help.src)) return null;
  const clean = { src: help.src };
  if (help.potion !== undefined) {
    const { id, to, amount: healing, regen } = help.potion ?? {};
    if (typeof id !== "string" || !/^[a-f\d-]{36}$/i.test(id) || !Number.isInteger(to) || to < 0 || to >= ARENA_CAP || !amount(healing) || regen !== 0 && !amount(regen)) return null;
    return { ...clean, potion: { id, to, amount: healing, regen } };
  }
  if (help.heal !== undefined) { if (!amount(help.heal)) return null; clean.heal = help.heal; }
  if (help.buffs !== undefined) {
    if (!Array.isArray(help.buffs) || help.buffs.length > HELP_BUFFS.size) return null;
    clean.buffs = [];
    for (const buff of help.buffs) {
      if (!Array.isArray(buff) || buff.length !== 3 || !HELP_BUFFS.has(buff[0]) || !amount(buff[1]) || !amount(buff[2])) return null;
      clean.buffs.push([buff[0], buff[0] === "regen" ? buff[1] : Math.min(HELP_BONUS, buff[1]), Math.min(HELP_SECS, buff[2])]);
    }
  }
  if (help.area !== undefined) {
    if (!Array.isArray(help.area) || help.area.length !== 3 || !help.area.every(n => Number.isInteger(n) && n >= 0 && n <= 65535)) return null;
    clean.area = [...help.area];
  }
  return clean.heal || clean.buffs?.length ? clean : null;
}
