import { addGearDrops } from "./extensions/gear.js";

// Native Pyramid monsters use the preceding wave roles' combat budget. Stage
// level scaling remains local to Pyramid and never alters shared definitions.
export const PYRAMID_MONSTERS = Object.freeze([
  { id: "mummy", name: "Mummy", level: 26, hp: 2875, speed: 55, damage: 28, exp: 15, radius: 18, undead: true },
  { id: "ancient_mummy", name: "Ancient Mummy", level: 27, hp: 3385, speed: 90, damage: 31, exp: 17, radius: 18, undead: true },
  { id: "isis", name: "Isis", level: 28, hp: 3600, speed: 82, damage: 33, exp: 19, radius: 18 },
  { id: "matyr", name: "Matyr", level: 7, hp: 150, speed: 118, damage: 11, exp: 5, radius: 15 },
  { id: "mimic", name: "Mimic", level: 27, hp: 2640, speed: 110, damage: 26, exp: 16, radius: 17 },
].map(Object.freeze));

export const PYRAMID_NAMES_ZH = Object.freeze({
  "Mummy": "木乃伊", "Ancient Mummy": "邪惡木乃伊", "Isis": "蛇女",
  "Matyr": "黑狐", "Mimic": "寶箱怪",
});

// Retain the replaced wave roles' gear rewards and rates. Cards are not aliased:
// a Mummy must never award an unrelated monster's card.
export const PYRAMID_GEAR_SOURCES = Object.freeze({
  mummy: "zombie", ancient_mummy: "skel_soldier", isis: "orc_skeleton",
  matyr: "baby_desert_wolf", mimic: "skel_archer",
});

export function registerPyramidGearDrops(table) {
  addGearDrops(table, PYRAMID_GEAR_SOURCES);
}

// Check the full movement path on maps with narrow corridors or pillars.
export function usesSweptMovement(game) {
  const map = game.script?.map;
  return game.stageId === "pyramid" || map === "lhz_dun01" || map === "lhz_dun01_arena" || map === "gl_knt01" || map === "gl_prison1" || map === "abyss_lake";
}

export function canPyramidMeleeHit(game, enemy, target) {
  return !usesSweptMovement(game) || !game.walk
    || game.walk.lineClear(enemy.x, enemy.y, target.x, target.y);
}

// Each swept movement/visibility sample is shorter than one collision cell.
// Match the flow field: a diagonal step needs both adjoining cardinal cells.
export function canPyramidStep(walk, x, y, nextX, nextY, cellSize = 32) {
  if (!walk.walkable(nextX, nextY)) return false;
  return Math.floor(x / cellSize) === Math.floor(nextX / cellSize)
    || Math.floor(y / cellSize) === Math.floor(nextY / cellSize)
    || walk.walkable(nextX, y) && walk.walkable(x, nextY);
}

// Collision treats an actor as a point, so without a margin a body drawn
// around that point sinks half into the wall beside it. Keep Pyramid actors
// half a cell away from blocked cells and wall corners. The point never
// leaves its own walkable cell, and a one-cell corridor keeps its centre line.
export function pyramidClearance(walk, x, y, cellSize = 32, radius = cellSize / 2) {
  if (!walk.walkable(x, y)) return [x, y];
  const cx = Math.floor(x / cellSize), cy = Math.floor(y / cellSize);
  const open = (dx, dy) => walk.walkable((cx + dx + .5) * cellSize, (cy + dy + .5) * cellSize);
  const left = cx * cellSize, top = cy * cellSize, right = left + cellSize, bottom = top + cellSize;
  const keep = (value, low, high, lowOpen, highOpen) => {
    const min = lowOpen ? -Infinity : low + radius, max = highOpen ? Infinity : high - radius;
    return min > max ? (low + high) / 2 : Math.min(max, Math.max(min, value));
  };
  x = keep(x, left, right, open(-1, 0), open(1, 0));
  y = keep(y, top, bottom, open(0, -1), open(0, 1));
  for (const [dx, dy] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
    if (open(dx, dy) || !open(dx, 0) || !open(0, dy)) continue;
    const px = dx < 0 ? left : right, py = dy < 0 ? top : bottom;
    let ox = x - px, oy = y - py, distance = Math.hypot(ox, oy);
    if (distance >= radius) continue;
    if (distance === 0) { ox = -dx; oy = -dy; distance = Math.SQRT2; }
    x = px + ox / distance * radius;
    y = py + oy / distance * radius;
  }
  return [x, y];
}

// Dash and leap skills place the player directly (Charge Attack, Shield
// Charge, New Moon Kick), checking only where they land. After each tick,
// undo any part of the player's move that entered or crossed a wall:
// the player stops at the wall instead of appearing on its far side. Walking
// is already swept, never ends inside a wall and moves less than a cell per
// tick, so it is left alone; jumping a wall takes a move of more than a cell.
export function keepPyramidPlayerOnSide(game, x, y, cellSize = 32) {
  const walk = game.walk, player = game.player;
  // A new floor of the large expedition is meant to be on the far side.
  if (!usesSweptMovement(game) || game.state === "cutscene" || (game.arrivedAt ?? -1) === game.time || !walk || !player || !walk.walkable(x, y)) return false;
  if (walk.walkable(player.x, player.y) && (Math.hypot(player.x - x, player.y - y) <= cellSize
      || walk.lineClear(x, y, player.x, player.y))) return false;
  [player.x, player.y] = walk.resolveSwept(x, y, player.x, player.y);
  return true;
}

export function pyramidSummonId(game, boss, id) {
  return game.stageId === "pyramid" && boss.def.id === "osiris" && id === "zombie" ? "mummy" : id;
}

export function pyramidChargeDistance(game, x, y, angle, requested) {
  if (!usesSweptMovement(game) || !game.walk) return requested;
  if (!Number.isFinite(requested) || requested <= 0) return 0;
  const dx = Math.cos(angle), dy = Math.sin(angle), bounds = game.bounds;
  let distance = 0, previousX = x, previousY = y;
  while (distance < requested) {
    const next = Math.min(requested, distance + 8);
    const nextX = x + dx * next, nextY = y + dy * next;
    if (bounds && (nextX <= bounds.x0 || nextX >= bounds.x1 || nextY <= bounds.y0 || nextY >= bounds.y1)) break;
    if (!canPyramidStep(game.walk, previousX, previousY, nextX, nextY)) break;
    distance = next; previousX = nextX; previousY = nextY;
  }
  return distance;
}

export function pyramidLootProtected(game) {
  if (game.stageId !== "pyramid") return false;
  if (game.closeAt >= 0 || game.lootUntil >= 0) return true;
  // Protect the frame in which the last boss dies, before the countdown starts.
  const schedule = game.script?.bosses, lastBoss = schedule?.at(-1)?.id;
  return !!lastBoss && game.nextBoss >= schedule.length && game.mvpsKilled.includes(lastBoss)
    && !game.enemies.some(enemy => enemy.def.boss && !enemy.dead && !enemy.removed);
}

const pyramidResourceKinds = new Set(["gem_blue", "gem_yellow", "gem_red", "zeny", "meat", "magnet"]);

export function capturePyramidResource(game, pickup) {
  if (game.stageId !== "pyramid" || pickup.dead || !pyramidResourceKinds.has(pickup.kind)) return;
  if (![pickup.x, pickup.y, pickup.value].every(Number.isFinite) || pickup.value < 0) return;
  return { kind: pickup.kind, x: pickup.x, y: pickup.y, value: pickup.value,
    magnet: pickup.magnet === true, vacuum: pickup.vacuum === true };
}

export function restorePyramidResource(game, saved) {
  if (game.stageId !== "pyramid" || !pyramidResourceKinds.has(saved.kind)) return false;
  if (![saved.x, saved.y, saved.value].every(Number.isFinite) || saved.value < 0) return true;
  const index = game.pickups.length;
  game.dropPickup(saved.kind, saved.x, saved.y, saved.kind === "zeny" ? 1 : saved.value);
  const pickup = game.pickups[index];
  if (pickup) {
    // Saved currency already includes drop bonuses; do not multiply it again.
    pickup.value = saved.value;
    pickup.magnet = saved.magnet === true;
    pickup.vacuum = saved.vacuum === true;
  }
  return true;
}

export function pyramidMoveDistance(game, x, y, distance) {
  const point = usesSweptMovement(game) ? game.movePath?.[0] : null;
  return point ? Math.min(distance, Math.hypot(point.x - x, point.y - y)) : distance;
}

export const PYRAMID_WAVES = Object.freeze([
  { from: 0, to: 90, pool: ["mummy", "skeleton", "familiar"], perSecond: 1.2, maxAlive: 55 },
  { from: 90, to: 180, pool: ["mummy", "skeleton", "isis", "drainliar"], perSecond: 2, maxAlive: 97 },
  { from: 180, to: 330, pool: ["skeleton", "isis", "ancient_mummy", "whisper"], perSecond: 2.8, maxAlive: 138 },
  { from: 330, to: 480, pool: ["isis", "ancient_mummy", "mimic", "mummy", "matyr"], perSecond: 3.6, maxAlive: 193 },
  { from: 480, to: 600, pool: ["ancient_mummy", "mimic", "isis", "whisper", "mummy"], perSecond: 4.6, maxAlive: 248 },
  { from: 600, to: 720, pool: ["ancient_mummy", "isis", "mimic", "skeleton", "mummy"], perSecond: 5.6, maxAlive: 300 },
].map(wave => Object.freeze({ ...wave, pool: Object.freeze(wave.pool) })));

// Native-map party stages whose monsters use the party flow field below.
const PARTY_FLOW_STAGES = new Set(["pyramid", "orc_village", "labyrinth", "glast_heim", "geffen_dungeon", "gl_knt01", "gl_prison1", "abyss_03"]);

// Party Pyramid: the native flow field starts from the local player only, so a
// monster chasing a teammate behind a wall would walk toward the host instead.
// Seed the field from every living party member and remember which member each
// cell leads to, so a monster chases the member it can actually reach first.
const UNREACHED = 65535;
const STEPS = Object.freeze([[1,0],[-1,0],[0,1],[0,-1],[1,1],[1,-1],[-1,1],[-1,-1]]);
const MULTI_FLOW = -2;

function partyFlowSources(game) {
  const allies = game.coop?.allies?.() ?? [];
  if (!allies.length) return null;
  return game.player.dead ? allies : [game.player, ...allies];
}

export function updatePyramidPartyFlow(game) {
  const walk = game.walk;
  if (!PARTY_FLOW_STAGES.has(game.stageId) || !walk || !game.coop) return false;
  const players = partyFlowSources(game);
  if (!players) return false;
  const cells = players.map(player => walk.cellOf(player.x, player.y));
  const key = `${cells.join(",")}|${walk.warpsKey}`;
  walk.flowPlayers = players;
  if (walk.flowCell === MULTI_FLOW && walk.partyFlowKey === key) return true;
  const { w, h, mask, dist, queue } = walk;
  const owner = walk.flowOwner ?? (walk.flowOwner = new Uint8Array(w * h));
  dist.fill(UNREACHED);
  let head = 0, tail = 0;
  cells.forEach((cell, index) => {
    if (cell < 0 || dist[cell] === 0) return;
    dist[cell] = 0; owner[cell] = index; queue[tail++] = cell;
  });
  while (head < tail) {
    const cell = queue[head++], x = cell % w, y = (cell - x) / w, next = dist[cell] + 1, from = owner[cell];
    for (const [dx, dy] of STEPS) {
      const nx = x + dx, ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
      const target = ny * w + nx;
      if (!mask[target] || dist[target] <= next || dx && dy && (!mask[y * w + nx] || !mask[ny * w + x])) continue;
      dist[target] = next; owner[target] = from; queue[tail++] = target;
    }
    for (const target of walk.links.get(cell) ?? []) {
      if (dist[target] <= next) continue;
      dist[target] = next; owner[target] = from; queue[tail++] = target;
    }
  }
  walk.flowCell = MULTI_FLOW;
  walk.partyFlowKey = key;
  return true;
}

// Keep the caller's straight-line choice when there is no party flow field.
export function pyramidPartyChaseTarget(game, enemy) {
  const walk = game.walk;
  if (!PARTY_FLOW_STAGES.has(game.stageId) || !walk || !game.coop || walk.flowCell !== MULTI_FLOW) return null;
  const cell = walk.cellOf(enemy.x, enemy.y);
  if (cell < 0 || walk.dist[cell] === UNREACHED) return null;
  const target = walk.flowPlayers?.[walk.flowOwner[cell]];
  return target && !target.dead ? target : null;
}
