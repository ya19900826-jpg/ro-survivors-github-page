// The shared world boss maps. Everyone who joins a hunt lands on the same Ant
// Hell map, up to ARENA_CAP players; the next player opens another map. All maps
// share the event's one pool (world-boss.mjs), which still counts every point:
// the arena only moves Maya, picks her casts and keeps her visible bar.
// A restart loses nothing but her position: browsers reconnect on their own.
import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { WebSocket, WebSocketServer } from "ws";
import {
  ARENA_PROTOCOL, ARENA_CAP, ARENA_TICK_MS, ARENA_NEAR, ARENA_NEAR_RANGE, ARENA_REFRESH_TICKS, ARENA_MAX_ACTS,
  ARENA_CELL, ARENA_MAP, ARENA_HOME, ARENA_CHAMBER, ARENA_SKILLS,
  ARENA_BONUS_SHARE, ARENA_ALIVE, ARENA_NO_TARGET, encodeArenaFrame, decodeArenaInput, validArenaAct,
  ARENA_MAX_HELP, ARENA_HELP_RANGE, validArenaHelp,
} from "../ro-survivors-frontend-2026-12-02/standalone-world-boss-arena-protocol.js";
import { WORLD_BOSS_PACE, WORLD_BOSS_POINTS_PER_BAR, WORLD_BOSS_MAX_POINTS_PER_SEC, validWorldBossRequest }
  from "../ro-survivors-frontend-2026-12-02/standalone-world-boss-protocol.js";
import { validatePartyProfile } from "../ro-survivors-frontend-2026-12-02/standalone-party-protocol.js";

const walk = readFileSync(new URL(`../ro-survivors-frontend-2026-12-02/assets/maps/${ARENA_MAP.name}/walk.bin`, import.meta.url));
const { x0, y0, x1, y1 } = ARENA_CHAMBER, W = x1 - x0 + 1, H = y1 - y0 + 1;
const cell = n => Math.floor(n / ARENA_CELL), centre = n => (n + .5) * ARENA_CELL;
export const arenaWalkable = (x, y) => {
  const cx = cell(x), cy = cell(y);
  return cx >= 0 && cy >= 0 && cx < ARENA_MAP.w && cy < ARENA_MAP.h && walk[cy * ARENA_MAP.w + cx] === 1;
};
const inChamber = (x, y) => { const cx = cell(x), cy = cell(y); return cx >= x0 && cx <= x1 && cy >= y0 && cy <= y1 && arenaWalkable(x, y); };
const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

// Speed 100 at the game's movement scale, on the hunt's fixed pace.
const SPEED = 100 * 1.3 * WORLD_BOSS_PACE;
// A player sends about 13 messages a second. After a network stall they all
// arrive at once, so half a minute of them may; a steady flood may not.
const MESSAGE_RATE = 30, MESSAGE_BURST = 400;
const AWAY_MS = 3000, HIT_MS = 10000, RETARGET_MS = 5000, IDLE_CLOSE_MS = 5 * 60000, BURROW_MS = 2000 / WORLD_BOSS_PACE;
// A slow phone needs a while to load the battle; a lost connection less to return.
const SEAT_HOLD_MS = 120000, SEAT_REJOIN_MS = 60000;
// The receiver checks the exact range on their own screen, where both have moved on.
const HELP_REACH = ARENA_HELP_RANGE + 300;
const HOME = { x: ARENA_HOME[0] * ARENA_CELL, y: ARENA_HOME[1] * ARENA_CELL };

// The last walkable point on a straight line, for her charge.
function chargeEnd(from, to, length) {
  const angle = Math.atan2(to.y - from.y, to.x - from.x);
  let { x, y } = from;
  for (let d = 16; d <= length; d += 16) {
    const nx = from.x + Math.cos(angle) * d, ny = from.y + Math.sin(angle) * d;
    if (!inChamber(nx, ny)) break;
    x = nx; y = ny;
  }
  return { x, y };
}

// Steps to the target over the chamber's cells; -1 is unreachable.
function flowField(target) {
  const field = new Int16Array(W * H).fill(-1), queue = [(cell(target.y) - y0) * W + cell(target.x) - x0];
  field[queue[0]] = 0;
  for (let i = 0; i < queue.length; i++) {
    const at = queue[i], cx = at % W, cy = Math.floor(at / W);
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = cx + dx, ny = cy + dy, next = ny * W + nx;
      if (nx < 0 || ny < 0 || nx >= W || ny >= H || field[next] >= 0 || walk[(ny + y0) * ARENA_MAP.w + nx + x0] !== 1) continue;
      field[next] = field[at] + 1; queue.push(next);
    }
  }
  return field;
}
function lineClear(a, b) {
  const steps = Math.ceil(distance(a, b) / 16);
  for (let i = 1; i < steps; i++) if (!arenaWalkable(a.x + (b.x - a.x) * i / steps, a.y + (b.y - a.y) * i / steps)) return false;
  return true;
}

function createMap(id, { now, random, cap }) {
  const players = new Map(), left = [];
  // How hard she is, from the dashboard (strengthOf in world-boss-settings.mjs).
  let strength = null;
  // She stops with her body next to the target, within reach of her jaws.
  const reach = () => 72 * strength.size + 40;
  let joined = [], tickCount = 0, eventId = null, lastAt = now(), closed = false;
  const maya = { x: HOME.x, y: HOME.y, bar: 1, share: 1, phase: 1, active: false, hiddenUntil: 0, busyUntil: 0, gcd: 2.5,
    ready: ARENA_SKILLS.map(() => random() * 3), target: null, retargetAt: 0, burst: null, field: null, fieldAt: 0, fieldFor: null };

  const say = (player, message) => player.send(typeof message === "string" ? message : JSON.stringify(message));
  const broadcast = message => { const text = JSON.stringify(message); for (const p of players.values()) p.send(text); };
  const fighting = at => [...players.values()].filter(p => p.state === ARENA_ALIVE && p.seenAt > 0 && at - p.seenAt < AWAY_MS);
  const reachable = p => inChamber(p.x, p.y);

  // A slot is reused at once, so its former owner's exit must go out first.
  const sayGoodbyes = () => { if (left.length) broadcast({ t: "leave", s: left.splice(0) }); };
  const mates = player => player.party ? [...players.values()].filter(p => p !== player && p.party === player.party) : [];
  function join({ key, profile, send, close, party = null }) {
    sayGoodbyes();
    let slot = 0;
    while (players.has(slot)) slot++;
    const at = now();
    const player = { slot, key, party, map: id, name: profile.name, look: profile.look, send, close, x: 0, y: 0, face: 0, state: ARENA_ALIVE, hp: 1,
      seenAt: 0, joinedAt: at, dirty: false, moved: false, total: null, allowance: 0, allowanceAt: at, barPoints: 0, hitAt: -Infinity, acts: [], near: [], nearAt: 0 };
    players.set(slot, player);
    say(player, { t: "welcome", v: ARENA_PROTOCOL, me: slot, map: id, cap,
      players: [...players.values()].filter(p => p !== player).map(p => [p.slot, p.name, p.look]),
      ...party ? { mates: mates(player).map(p => p.slot) } : {} });
    joined.push(player);
    return player;
  }
  function leave(player) {
    if (players.get(player.slot) !== player) return;
    players.delete(player.slot);
    joined = joined.filter(p => p !== player);
    left.push(player.slot);
    if (maya.target === player) { maya.target = null; maya.retargetAt = 0; }
  }

  // Points are only for her visible bar. The pool counts the player's reports.
  function input(player, value) {
    const at = now();
    const was = player.seenAt;
    player.seenAt = at;
    if (arenaWalkable(value.x, value.y)) {
      if (player.x !== value.x || player.y !== value.y) player.dirty = true;
      player.x = value.x; player.y = value.y;
    }
    if (player.face !== value.face || player.state !== value.state || Math.abs(player.hp - value.hp) > .01 || !was) player.dirty = true;
    player.face = value.face; player.state = value.state; player.hp = value.hp;
    // Two seconds of the reporting limit may arrive at once, never more.
    const rate = strength?.rate ?? WORLD_BOSS_MAX_POINTS_PER_SEC;
    player.allowance = Math.min(rate * 2, player.allowance + (at - player.allowanceAt) / 1000 * rate);
    player.allowanceAt = at;
    const dealt = player.total === null ? 0 : Math.max(0, value.points - player.total);
    player.total = value.points;
    if (!dealt || !maya.active || at < maya.hiddenUntil) return;
    const points = Math.min(dealt, player.allowance);
    player.allowance -= points; player.hitAt = at; player.barPoints += points;
    const hitters = Math.max(1, [...players.values()].reduce((n, p) => n + (at - p.hitAt < HIT_MS), 0));
    maya.bar -= points / (WORLD_BOSS_POINTS_PER_BAR * hitters * (strength?.bar ?? 1));
    if (maya.bar <= 1e-6) burrow(at);
  }
  function acts(player, list) {
    if (!Array.isArray(list)) return false;
    for (const value of list.slice(0, ARENA_MAX_ACTS)) {
      const act = validArenaAct(value);
      if (!act) return false;
      if (player.acts.length < ARENA_MAX_ACTS) player.acts.push(JSON.stringify([player.slot, ...act]));
    }
    return true;
  }

  // Heals and buffs reach the player's own party on this map, never strangers.
  function help(player, list) {
    if (!Array.isArray(list)) return false;
    const { x, y } = player, friends = mates(player).filter(p => p.state === ARENA_ALIVE && distance(p, player) <= HELP_REACH);
    if (!friends.length) return true;
    const effects = list.slice(0, ARENA_MAX_HELP).map(validArenaHelp).filter(Boolean);
    for (const p of friends) {
      const mine = effects.filter(effect => !effect.potion || effect.potion.to === p.slot);
      if (mine.length) say(p, { t: "help", x: Math.round(x), y: Math.round(y), a: mine });
    }
    return true;
  }

  function burrow(at) {
    maya.bar = 1; maya.hiddenUntil = at + BURROW_MS; maya.busyUntil = Math.max(maya.busyUntil, maya.hiddenUntil); maya.burst = null;
    for (const p of players.values()) {
      say(p, { t: "burrow", bonus: Math.round(p.barPoints * ARENA_BONUS_SHARE * 10) / 10 });
      p.barPoints = 0;
    }
  }

  function chooseTarget(at, crowd) {
    const near = crowd.filter(reachable).sort((a, b) => distance(a, maya) - distance(b, maya));
    if (!near.length) return null;
    // Nearby players take turns, so one person cannot hold her all hunt.
    maya.retargetAt = at + RETARGET_MS;
    return near[Math.floor(random() ** 2 * Math.min(near.length, 12))];
  }

  function cast(index, at, crowd) {
    const skill = ARENA_SKILLS[index], target = maya.target;
    let targets = [target];
    if (skill?.spread) {
      const count = Math.min(strength.spreadMax, 1 + Math.floor(crowd.length / strength.spread));
      const others = crowd.filter(p => p !== target && distance(p, maya) <= skill.range);
      while (targets.length < count && others.length) targets.push(others.splice(Math.floor(random() * others.length), 1)[0]);
    }
    broadcast({ t: "cast", i: index, seed: Math.floor(random() * 2 ** 31), x: Math.round(maya.x), y: Math.round(maya.y), to: targets.map(p => p.slot) });
    maya.busyUntil = at + skill.secs * 1000 / WORLD_BOSS_PACE;
    if (skill.burst) maya.burst = { aimAt: at + skill.burst.aimAt * 1000 / WORLD_BOSS_PACE, landAt: at + skill.burst.landAt * 1000 / WORLD_BOSS_PACE, target, spot: null };
    if (skill.charge) maya.burst = { aimAt: 0, landAt: at + 1200 / WORLD_BOSS_PACE, target, spot: chargeEnd(maya, target, skill.charge) };
    maya.ready[index] = skill.cd / strength.casting;
    maya.gcd = 2.2 * (maya.phase === 3 ? .7 : 1) / strength.casting;
  }

  function moveMaya(at, ms) {
    const crowd = fighting(at), secs = ms / 1000 * WORLD_BOSS_PACE;
    if (maya.burst) {
      const { burst } = maya;
      if (!burst.spot && at >= burst.aimAt) burst.spot = reachable(burst.target) ? { x: burst.target.x, y: burst.target.y } : { x: maya.x, y: maya.y };
      if (at >= burst.landAt) { maya.x = burst.spot.x; maya.y = burst.spot.y; maya.burst = null; }
    }
    if (!maya.target || at >= maya.retargetAt || !crowd.includes(maya.target) || !reachable(maya.target)) maya.target = chooseTarget(at, crowd);
    maya.gcd -= secs;
    for (let i = 0; i < maya.ready.length; i++) maya.ready[i] -= secs;
    if (at < maya.busyUntil) return;
    const goal = maya.target ?? HOME, far = distance(maya, goal);
    if (maya.target && maya.gcd <= 0) {
      const usable = ARENA_SKILLS.flatMap((skill, i) => maya.phase >= skill.phase && maya.ready[i] <= 0 && far <= skill.range ? [i] : []);
      if (usable.length) return cast(usable[Math.floor(random() * usable.length)], at, crowd);
    }
    if (far <= (maya.target ? reach() : 8)) return;
    let step = SPEED * (maya.phase === 3 ? 1.3 : 1) * ms / 1000, to = goal;
    if (!lineClear(maya, goal)) {
      if (!maya.field || maya.fieldFor !== maya.target || at - maya.fieldAt > 500) { maya.field = flowField(goal); maya.fieldAt = at; maya.fieldFor = maya.target; }
      const cx = cell(maya.x) - x0, cy = cell(maya.y) - y0, here = maya.field[cy * W + cx];
      let best = here;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nx = cx + dx, ny = cy + dy, value = nx < 0 || ny < 0 || nx >= W || ny >= H ? -1 : maya.field[ny * W + nx];
        if (value >= 0 && value < best) { best = value; to = { x: centre(nx + x0), y: centre(ny + y0) }; }
      }
      if (best === here) return;
    }
    const d = distance(maya, to);
    step = Math.min(step, to === goal ? d - (maya.target ? reach() : 0) : d);
    if (step <= 0) return;
    const nx = maya.x + (to.x - maya.x) / d * step, ny = maya.y + (to.y - maya.y) / d * step;
    if (inChamber(nx, ny)) { maya.x = nx; maya.y = ny; }
    else if (to !== goal) { maya.x = to.x; maya.y = to.y; }
  }

  // status: {id, active, share, phase, result, strength} of the event.
  function tick(status) {
    if (closed) return;
    const at = now(), ms = Math.min(500, Math.max(0, at - lastAt));
    lastAt = at; tickCount++;
    strength = status.strength;
    if (status.id !== eventId) {
      eventId = status.id;
      Object.assign(maya, { x: HOME.x, y: HOME.y, bar: 1, hiddenUntil: 0, busyUntil: 0, gcd: 2.5, target: null, burst: null });
      for (const p of players.values()) p.barPoints = 0;
    }
    if (maya.active && !status.active) broadcast({ t: "event", result: status.result ?? null });
    maya.active = status.active; maya.share = status.share; maya.phase = status.phase;

    sayGoodbyes();
    if (joined.length) {
      const fresh = joined; joined = [];
      for (const p of players.values()) {
        const list = fresh.filter(other => other !== p);
        // Players who arrived in the same tick already have the earlier ones.
        const unknown = fresh.includes(p) ? list.filter(other => fresh.indexOf(other) > fresh.indexOf(p)) : list;
        const friends = p.party ? unknown.filter(o => o.party === p.party) : [];
        if (unknown.length) say(p, { t: "join", p: unknown.map(o => [o.slot, o.name, o.look]), ...friends.length ? { mates: friends.map(o => o.slot) } : {} });
      }
    }
    if (status.active && at >= maya.hiddenUntil) moveMaya(at, ms);
    for (const p of players.values()) { p.moved = p.dirty; p.dirty = false; }

    const all = [...players.values()].filter(p => p.seenAt > 0);
    for (const p of players.values()) {
      const away = at - Math.max(p.seenAt, p.joinedAt);
      if (away > IDLE_CLOSE_MS) { p.close("idle"); continue; }
      // A hidden tab only needs to stay in touch.
      if (away > AWAY_MS && tickCount % 10) continue;
      if (at - p.nearAt >= 500) {
        p.nearAt = at;
        // Party members come first, and their position stays fresh at any distance.
        const friend = o => p.party !== null && o.party === p.party;
        p.near = all.filter(o => o !== p && distance(o, p) <= ARENA_NEAR_RANGE).sort((a, b) => friend(b) - friend(a) || distance(a, p) - distance(b, p)).slice(0, ARENA_NEAR);
        p.nearSet = new Set([...p.near, ...mates(p)]);
      }
      const rows = all.filter(o => o !== p && (o.moved && p.nearSet.has(o) || (tickCount + o.slot) % ARENA_REFRESH_TICKS === 0));
      p.send(encodeArenaFrame({ ...maya, hidden: at < maya.hiddenUntil, target: maya.target?.slot ?? ARENA_NO_TARGET, players: players.size, rows }));
      const list = [];
      for (const o of p.near) for (const act of o.acts) if (list.length < 10) list.push(act);
      if (list.length) p.send(`{"t":"acts","a":[${list.join(",")}]}`);
    }
    for (const p of players.values()) p.acts.length = 0;
  }
  return { id, players, maya, join, leave, input, acts, help, tick, close() { closed = true; } };
}

export function createWorldBossArena({ worldBoss, now = Date.now, random = Math.random, cap = ARENA_CAP, maxMaps = 10 }) {
  if (!Number.isInteger(cap) || cap < 1 || cap > ARENA_CAP) throw new RangeError(`WORLD_BOSS_ARENA_CAP must be 1–${ARENA_CAP}`);
  const maps = new Map(), seats = new Map();
  // A party enters with one ticket per member, all for the same map. A ticket
  // without a player holds its seat until "until"; it stays valid afterwards, but
  // then only finds the party again if the map still has room.
  const parties = new Map(), tickets = new Map();
  let nextId = 1, cached = null, cachedAt = -Infinity, endedAt = 0;
  // view() sorts the ranking, so read it twice a second, not on every tick.
  function event(fresh = false) {
    const at = now();
    if (fresh || !cached || at - cachedAt >= 500) {
      const { active, event: current } = worldBoss.view();
      cached = { id: current?.id ?? null, active, share: current?.share ?? 1, phase: current?.phase ?? 1, result: current?.result ?? null, strength: worldBoss.strength };
      cachedAt = at;
    }
    return cached;
  }
  const held = (map, except = null) => {
    let count = 0;
    for (const ticket of tickets.values()) count += ticket !== except && !ticket.player && ticket.party.map === map.id && ticket.until > now();
    return count;
  };
  const taken = (map, except) => map.players.size + held(map, except);
  // Fill the busiest map first: a hunt should feel crowded, not spread out.
  function place(size) {
    const room = [...maps.values()].map(map => ({ map, used: taken(map) })).filter(({ used }) => used + size <= cap)
      .sort((a, b) => b.used - a.used || a.map.id - b.map.id)[0];
    if (room) return room.map;
    if (size > cap || maps.size >= maxMaps) return null;
    let id = 1; while (maps.has(id)) id++;
    const map = createMap(id, { now, random, cap });
    maps.set(id, map);
    return map;
  }
  function disband(party) {
    parties.delete(party.owner);
    for (const ticket of party.tickets) tickets.delete(ticket.token);
  }
  function tidy(map) {
    if (map.players.size || held(map)) return;
    map.close(); maps.delete(map.id);
  }
  return {
    cap, maps,
    status: () => ({ cap, maps: maps.size, players: seats.size }),
    // Seats for a whole party on one map, or none at all: {tickets} or {error}.
    // owner names the party; asking again gives up the seats it still held.
    reserve(owner, size) {
      const { active, id } = event(true);
      for (const party of [...parties.values()]) if (party.owner === owner || party.event !== id) disband(party);
      if (!active) return { error: "closed" };
      const map = place(size);
      if (!map) return { error: "full" };
      const party = { owner, event: id, map: map.id, tickets: [] };
      for (let i = 0; i < size; i++) {
        const ticket = { token: randomBytes(24).toString("base64url"), party, player: null, used: false, until: now() + SEAT_HOLD_MS };
        party.tickets.push(ticket); tickets.set(ticket.token, ticket);
      }
      parties.set(owner, party);
      return { tickets: party.tickets.map(ticket => ticket.token) };
    },
    // A new ticket for one member whose party is still on its map: someone who fell
    // and went home, or who joined the party later. old: that member's previous
    // ticket, which this one replaces. {ticket} or {error}.
    renew(owner, old = null) {
      const { active, id } = event(true), party = parties.get(owner);
      if (!active || party?.event !== id) return { error: "closed" };
      this.release(old);
      const map = maps.get(party.map);
      // Without a map everyone is between connections: join() finds the party a new one.
      if (map && taken(map) >= cap) return { error: "full" };
      const ticket = { token: randomBytes(24).toString("base64url"), party, player: null, used: false, until: now() + SEAT_HOLD_MS };
      party.tickets.push(ticket); tickets.set(ticket.token, ticket);
      return { ticket: ticket.token };
    },
    // The member left the party for good. Somebody still fighting stays on the map.
    release(token) {
      const ticket = tickets.get(token);
      if (!ticket || ticket.player) return;
      tickets.delete(token);
      ticket.party.tickets = ticket.party.tickets.filter(other => other !== ticket);
      const map = maps.get(ticket.party.map);
      if (map) tidy(map);
    },
    playing(token) { return !!tickets.get(token)?.player; },
    // A ticket nobody has come in with yet, for a member who missed the start.
    unused(token) { const ticket = tickets.get(token); return !!ticket && !ticket.used && ticket.until > now(); },
    // token: this member's ticket from reserve(). An unknown one (the service was
    // restarted, or the ticket is from an earlier event) joins like anyone else.
    join({ key, profile, send, close, token = null }) {
      const { active, id } = event(true);
      if (!active) return { error: "closed" };
      seats.get(key)?.close("replaced");
      const known = tickets.get(token), ticket = known?.party.event === id ? known : null;
      ticket?.player?.close("replaced");
      let map = ticket ? maps.get(ticket.party.map) : place(1);
      if (ticket && !map) {
        // Everyone was gone for a while. The party moves together to a new map.
        map = place(ticket.party.tickets.length) ?? place(1);
        if (map) ticket.party.map = map.id;
      } else if (ticket && taken(map, ticket) >= cap) map = place(1);
      if (!map) return { error: "full" };
      const player = map.join({ key, profile, send, close, party: ticket?.party ?? null });
      if (ticket) { ticket.player = player; ticket.used = true; player.ticket = ticket; }
      seats.set(key, player);
      return { player };
    },
    // done: the player went home. A lost connection keeps a party member's seat
    // for a while, so that coming back does not split the party.
    leave(player, done = false) {
      if (seats.get(player.key) === player) seats.delete(player.key);
      const map = maps.get(player.map), { ticket } = player;
      map?.leave(player);
      if (ticket?.player === player) { ticket.player = null; ticket.until = done ? 0 : now() + SEAT_REJOIN_MS; }
      if (map) tidy(map);
    },
    input(player, value) { maps.get(player.map)?.input(player, value); },
    acts(player, list) { return maps.get(player.map)?.acts(player, list) ?? true; },
    help(player, list) { return maps.get(player.map)?.help(player, list) ?? true; },
    tick() {
      if (!maps.size) return;
      const status = event();
      for (const map of [...maps.values()]) { map.tick(status); tidy(map); }
      // Leave time for the last reports and the result screen.
      if (status.active) endedAt = 0;
      else if (!endedAt) endedAt = now();
      else if (now() - endedAt > 30000) for (const player of [...seats.values()]) player.close("ended");
    },
  };
}

export function mountWorldBossArena(arena, { identity, allowedOrigin, limited, clientAddress, joinsPerMinute = 240 }) {
  const sockets = new WebSocketServer({ noServer: true, maxPayload: 4096, perMessageDeflate: false });
  const ticker = setInterval(() => arena.tick(), ARENA_TICK_MS);
  ticker.unref();
  const heartbeat = setInterval(() => {
    for (const ws of sockets.clients) {
      if (ws.quiet) { ws.terminate(); continue; }
      ws.quiet = true; ws.ping();
    }
  }, 30000);
  heartbeat.unref();
  function upgrade(request, socket, head) {
    if (!allowedOrigin(request.headers.origin) || limited("wb-arena:" + clientAddress(request), 1, joinsPerMinute, 60000)) {
      socket.write("HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n"); socket.destroy(); return;
    }
    sockets.handleUpgrade(request, socket, head, ws => connect(ws, request));
  }
  function connect(ws, request) {
    let player = null, asked = false, allowance = MESSAGE_BURST, countedAt = Date.now();
    const bye = reason => { if (ws.readyState === WebSocket.OPEN) ws.close(1008, reason); };
    const dismiss = error => { if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ t: "error", error })); bye(error); };
    const leave = (done = false) => { if (player) { const gone = player; player = null; arena.leave(gone, done); } };
    const timer = setTimeout(() => dismiss("hello"), 5000); timer.unref();
    ws.on("error", () => {});
    ws.on("pong", () => { ws.quiet = false; });
    // The game closes with 1000 when the hunt is over for this player.
    ws.on("close", code => { clearTimeout(timer); leave(code === 1000); });
    ws.on("message", (raw, binary) => {
      ws.quiet = false;
      const at = Date.now();
      allowance = Math.min(MESSAGE_BURST, allowance + (at - countedAt) / 1000 * MESSAGE_RATE) - 1; countedAt = at;
      if (allowance < 0) return dismiss("rate");
      if (binary) {
        const value = decodeArenaInput(raw);
        if (!value) return dismiss("bad_request");
        // Inputs already on their way when a seat was replaced are not errors.
        if (player) arena.input(player, value);
        else if (!asked) dismiss("hello");
        return;
      }
      let message; try { message = JSON.parse(raw.toString()); } catch { return dismiss("bad_request"); }
      if (message?.t === "acts") { if (player && !arena.acts(player, message.a)) dismiss("bad_request"); return; }
      if (message?.t === "help") { if (player && !arena.help(player, message.a)) dismiss("bad_request"); return; }
      if (message?.t !== "hello" || asked) return dismiss("bad_request");
      asked = true;
      if (message.v !== ARENA_PROTOCOL) return dismiss("version");
      const who = validWorldBossRequest({ kind: message.kind, id: message.id, name: message.profile?.name }), profile = validatePartyProfile(message.profile);
      if (!who || !profile) return dismiss("bad_request");
      Promise.resolve(identity(who, request)).then(key => {
        if (!key) return dismiss("unauthorized");
        if (ws.readyState !== WebSocket.OPEN) return;
        clearTimeout(timer);
        const result = arena.join({ key, profile, token: typeof message.party === "string" ? message.party : null,
          send(data) {
            if (ws.readyState !== WebSocket.OPEN) return;
            // A stalled connection must not pile up frames. It can rejoin.
            if (ws.bufferedAmount > 131072) { ws.terminate(); return; }
            ws.send(data);
          },
          close(reason) { leave(); dismiss(reason); } });
        if (result.error) return dismiss(result.error);
        player = result.player;
      }, () => dismiss("unauthorized"));
    });
  }
  return { upgrade, status: arena.status,
    close() { clearInterval(ticker); clearInterval(heartbeat); for (const ws of sockets.clients) ws.terminate(); sockets.close(); } };
}
