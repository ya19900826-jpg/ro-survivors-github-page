// The shared world boss map in the browser: everyone's Maya moves, casts and
// burrows as the battle service says (server/world-boss-arena.mjs), and the
// other players appear around her. Small monsters, loot and level-ups stay
// personal, and damage still counts through the normal hunt reports. Without a
// connection the player's game stands still until it is back: there is no solo copy
// of the world boss to go on against.
import {
  ARENA_PROTOCOL, ARENA_NEAR, ARENA_INPUT_MS, ARENA_IDLE_INPUT_MS, ARENA_MAX_ACTS, ARENA_SKILLS, ARENA_ALIVE, ARENA_DEAD, ARENA_BUSY,
  ARENA_HELP_MS, ARENA_MAX_HELP, validArenaHelp, decodeArenaFrame, encodeArenaInput,
} from "./standalone-world-boss-arena-protocol.js";
import { WORLD_BOSS_PACE, WORLD_BOSS_REPORT_SECS } from "./standalone-world-boss-protocol.js";

export const ARENA_TOUCH_AVATARS = 15;
const STALE_MS = 5000, ACTS_MS = 200, PICK_MS = 500, TREMOR_VIEW = 1000, MAYA_NID = 1;
// How long to wait for the event's own result before giving up on a closed map.
const GIVE_UP_MS = 15000;
// After these the service would only refuse again.
const FINAL = new Set(["replaced", "version", "closed", "ended", "full", "unauthorized", "bad_request"]);

export function worldBossArenaUrl(endpoint) {
  try {
    const url = new URL(endpoint);
    url.protocol = url.protocol === "https:" ? "wss:" : "ws:";
    url.pathname += "/socket";
    return url.href;
  } catch { return null; }
}

// The service checks names like a party does.
export function arenaName(name) {
  const clean = String(name ?? "").replace(/[^\p{L}\p{N} _-]/gu, "").trim().slice(0, 16).trim();
  return clean.length >= 2 ? clean : "Hunter " + clean;
}

// party: this member's ticket when a party came in together (server/party-server.mjs).
// native: the game's own avatars, labels and boss casts (build/main).
export function mountWorldBossArena({ game: g, boss, run, endpoint, look, party = null, native, text = (es, en) => en, touch = false, WebSocketImpl = globalThis.WebSocket, clock = () => performance.now() }) {
  const people = new Map(), byNid = new Map([[MAYA_NID, boss]]), limit = touch ? ARENA_TOUCH_AVATARS : ARENA_NEAR;
  const url = worldBossArenaUrl(endpoint);
  let ws = null, me = null, destroyed = false, final = "", closedAt = 0, askedAt = -Infinity, failures = 0, retry = 0, placed = false;
  let frame = null, frameAt = -Infinity, points = 0, acts = [], actsAt = -Infinity, sentAt = -Infinity, sentKey = "", pickedAt = -Infinity;
  let burrows = [], phasesDone = 0, helps = [], helpedAt = -Infinity;
  const mates = new Map();
  boss.nid = MAYA_NID;

  const live = () => !destroyed && me !== null && frame?.active === true && clock() - frameAt < STALE_MS;
  const status = () => live() ? "live" : final || destroyed ? "off" : frameAt === -Infinity ? "joining" : "lost";
  // Why this player cannot come back, or null. After a normal end of the event the
  // hunt report brings the result; this is only for when it does not come.
  function failed() {
    if (destroyed || live() || run.over()) return null;
    if (["replaced", "full", "version"].includes(final)) return final;
    const event = run.state?.event, serverNow = (run.state?.now ?? Date.now()) + Date.now() - run.receivedAt;
    if (final && clock() - closedAt > GIVE_UP_MS || event && serverNow > event.endsAt + GIVE_UP_MS) return "lost";
    return null;
  }
  // True while the player's own game has to stand still.
  const holding = () => !destroyed && !live() && !run.finishing && !run.over() && !run.ended && !failed() && !g.player.dead && g.state !== "over";
  // What the game's own party heals and buffs need to know about the team
  // (standalone-party-healing.js). HP is a share here, so everyone's maximum is 1.
  const team = party ? {
    started: true, mates, link: { get online() { return live(); } }, get me() { return me; },
    shareParty(effect) { if (live() && mates.size && helps.length < ARENA_MAX_HELP * 3) helps.push(effect); },
  } : null;
  if (team) g.huntTeam = team;
  const notice = document.createElement("div");
  notice.id = "wb-wait"; notice.hidden = true;
  notice.setAttribute("role", "status");
  document.body.append(notice);
  let heldSince = null;
  function wait(at) {
    const held = holding();
    heldSince = held ? heldSince ?? at : null;
    // The normal end of an event also stops the frames for a moment.
    notice.hidden = !held || at - heldSince < 400;
    if (!held) return;
    const line = status() === "joining"
      ? text("Entrando en el mapa compartido…", "Joining the shared map…", "正在進入多人戰場…", "Entrando no mapa compartilhado…", "共有マップに入場中…")
      : text("Reconectando… La partida espera por ti", "Reconnecting… Your fight is on hold", "重新連線中… 戰鬥已暫停，連上後繼續", "Reconectando… Sua luta está em espera", "再接続中… 戦闘は一時停止しています");
    if (notice.textContent !== line) notice.textContent = line;
    // The battle sends its reports as it runs. Standing still, ask here how the event goes.
    if (at - askedAt >= WORLD_BOSS_REPORT_SECS * 1000) { askedAt = at; run.flush(); }
  }

  function forget(person) {
    person.avatar?.destroy(); person.label?.remove();
    person.avatar = person.label = null;
  }
  function clear() { for (const person of people.values()) forget(person); people.clear(); mates.clear(); helps = []; }
  function meet([slot, name, look], friends = []) {
    if (slot === me) return;
    const old = people.get(slot);
    if (old) forget(old);
    const person = { slot, name, look, mate: friends.includes(slot), x: 0, y: 0, face: 0, state: ARENA_ALIVE, hp: 1, mhp: 1, seen: false, avatar: null, label: null,
      get down() { return this.state !== ARENA_ALIVE; } };
    people.set(slot, person);
    if (person.mate) mates.set(slot, person); else mates.delete(slot);
  }

  function connect() {
    if (destroyed || final) return;
    if (!url) { final = "bad_request"; closedAt = clock(); return; }
    let socket;
    try { socket = new WebSocketImpl(url); } catch { return again(); }
    ws = socket;
    socket.binaryType = "arraybuffer";
    socket.onopen = () => socket.send(JSON.stringify({ t: "hello", v: ARENA_PROTOCOL, kind: "anon", id: run.pid, profile: { name: arenaName(run.name), look }, ...party ? { party } : {} }));
    socket.onmessage = event => {
      if (ws !== socket || destroyed) return;
      if (typeof event.data !== "string") { const next = decodeArenaFrame(event.data); if (next) receiveFrame(next); return; }
      let message; try { message = JSON.parse(event.data); } catch { return; }
      receive(message);
    };
    socket.onclose = event => {
      if (ws !== socket) return;
      ws = null; me = null; frame = null; clear();
      if (FINAL.has(event.reason)) { final = event.reason; closedAt = clock(); }
      again();
    };
  }
  function again() {
    if (destroyed || final) return;
    failures++;
    clearTimeout(retry);
    retry = setTimeout(connect, Math.min(15000, 1000 * 2 ** (failures - 1)) * (.75 + Math.random() * .5));
  }

  function receive(message) {
    if (message.t === "welcome") {
      clear(); me = message.me; failures = 0; sentKey = ""; run.arenaMap = message.map;
      message.players.forEach(row => meet(row, message.mates));
      if (!placed) { placed = true; spread(); }
    } else if (me === null) return;
    else if (message.t === "join") message.p.forEach(row => meet(row, message.mates));
    else if (message.t === "leave") for (const slot of message.s) { const person = people.get(slot); if (person) { forget(person); people.delete(slot); mates.delete(slot); } }
    else if (message.t === "cast") cast(message);
    else if (message.t === "burrow") burrows.push(message.bonus);
    else if (message.t === "acts") for (const [slot, ...act] of message.a) show(people.get(slot), act);
    else if (message.t === "help") {
      // The game checks the range, that this player is alive, and a potion's target.
      if (team && active()) for (const value of message.a) { const effect = validArenaHelp(value); if (effect) g.receiveParty(effect, message.x, message.y); }
    }
    // Everyone hears the end at the same moment, not at their next report.
    else if (message.t === "event") run.flush();
  }

  // A hundred players start on the same cell. Step aside before the fight.
  function spread() {
    if (g.time > 5 || g.player.dead) return;
    const angle = Math.random() * Math.PI * 2, distance = 60 + Math.random() * 260;
    const x = g.player.x + Math.cos(angle) * distance, y = g.player.y + Math.sin(angle) * distance * .7;
    if (!g.walk?.walkable(x, y) || !g.walk.lineClear(g.player.x, g.player.y, x, y)) return;
    g.player.x = x; g.player.y = y; g.movePath = null;
    g.walk.updateFlow(x, y); g.updateCamera();
  }

  function receiveFrame(next) {
    const at = clock(), secs = (at - frameAt) / 1000;
    // Speeds in game seconds, like the party host's.
    const steady = frame && secs > .03 && secs < .5 && Math.hypot(next.x - frame.x, next.y - frame.y) < 120;
    boss.netVx = steady ? (next.x - frame.x) / secs / WORLD_BOSS_PACE : 0;
    boss.netVy = steady ? (next.y - frame.y) / secs / WORLD_BOSS_PACE : 0;
    boss.netX = next.x; boss.netY = next.y; boss.netAge = 0; boss.netMine = false;
    const moved = frame?.bar !== next.bar;
    frame = next; frameAt = at;
    // The others hurt her too, so her bar moves without this player's hits.
    if (moved && !boss.dead && !boss.removed) g.events.onBosses(g.bosses);
    for (const row of next.rows) {
      const person = people.get(row.slot);
      if (!person) continue;
      Object.assign(person, row, { seen: true });
      person.avatar?.push(row.x, row.y, row.face);
    }
  }

  const spot = slot => {
    if (slot === me) return () => g.player;
    const person = people.get(slot), last = person ? { x: person.x, y: person.y } : { x: boss.x, y: boss.y };
    return () => people.get(slot) === person && person ? person : last;
  };
  // Choosing a card does not stop the fight. Only a pause or a hidden tab does.
  const active = () => g.state === "playing" || g.state === "levelup";
  const watching = () => active() && !boss.dead && !boss.removed && !(boss.hiddenUntil > g.time);
  function cast({ i, seed, x, y, to }) {
    // Nothing can land on a player who has paused or finished.
    if (!watching() || !ARENA_SKILLS[i]) return;
    boss.x = boss.netX = x; boss.y = boss.netY = y; boss.netVx = boss.netVy = 0;
    const spread = ARENA_SKILLS[i].spread;
    to.forEach((slot, n) => {
      const aim = spot(slot);
      if (n && (!spread || Math.hypot(aim().x - g.player.x, aim().y - g.player.y) > TREMOR_VIEW)) return;
      native.cast(boss, i, seed + n, aim);
    });
  }
  function show(person, [skill, level, shot]) {
    const player = person?.avatar?.player;
    if (!player || player.dead || person.state !== ARENA_ALIVE || !active()) return;
    player.attack();
    if (shot === 0 || !native.room()) return;
    person.avatar.cast([skill, level, shot === "m" ? { e: [MAYA_NID] } : Array.isArray(shot) ? { x: shot[0], y: shot[1], r: shot[2] } : { r: shot }], byNid);
  }

  const onSkillCast = g.onSkillCast.bind(g);
  g.onSkillCast = weapon => {
    onSkillCast(weapon);
    if (!live() || g.player.dead || acts.length >= ARENA_MAX_ACTS) return;
    const act = native.act(weapon);
    if (act) acts.push(act);
  };

  // Draw the party, then the closest players. A little slack keeps two of them from swapping
  // places at the edge of the limit on every check.
  function pick() {
    const near = [...people.values()].filter(p => p.seen).sort((a, b) => b.mate - a.mate || Math.hypot(a.x - g.player.x, a.y - g.player.y) - Math.hypot(b.x - g.player.x, b.y - g.player.y));
    near.forEach((person, rank) => {
      if (person.avatar && rank >= limit * 1.2) forget(person);
      else if (!person.avatar && rank < limit) {
        const label = document.createElement("div"), name = document.createElement("b"), bar = document.createElement("i");
        label.className = "run-mate hunt-mate" + (person.mate ? " party" : "");
        name.textContent = person.name;
        bar.append(document.createElement("span"));
        label.append(name, bar);
        document.getElementById("run-labels").append(label);
        person.label = label;
        person.avatar = native.avatar({ id: person.slot + 1, name: person.name, look: person.look, x: person.x, y: person.y, f: person.face }, label);
      }
    });
  }

  function send(at) {
    if (me === null || ws?.readyState !== 1) return;
    const state = g.player.dead ? ARENA_DEAD : active() ? ARENA_ALIVE : ARENA_BUSY;
    const input = { x: g.player.x, y: g.player.y, face: native.face(g.player), state, hp: g.hp / g.stats.maxHp, points };
    const key = [Math.round(input.x), Math.round(input.y), input.face, state, Math.round(input.hp * 50), Math.floor(points)].join();
    if (at - sentAt >= (key === sentKey ? ARENA_IDLE_INPUT_MS : ARENA_INPUT_MS)) { sentAt = at; sentKey = key; ws.send(encodeArenaInput(input)); }
    if (acts.length && at - actsAt >= ACTS_MS) { actsAt = at; ws.send(JSON.stringify({ t: "acts", a: acts })); acts = []; }
    if (helps.length && at - helpedAt >= ARENA_HELP_MS) { helpedAt = at; ws.send(JSON.stringify({ t: "help", a: helps.splice(0, ARENA_MAX_HELP) })); }
  }

  function destroy() {
    if (destroyed) return;
    destroyed = true;
    clearTimeout(retry);
    clear();
    if (team && g.huntTeam === team) delete g.huntTeam;
    native.leave?.();
    notice.remove();
    const socket = ws;
    ws = null;
    socket?.close(1000);
  }

  connect();
  return {
    live, status, holding, failed, destroy,
    get count() { return frame?.players ?? 0; },
    team,
    get mates() { return [...mates.values()].map(p => p.name); },
    get share() { return frame?.share ?? 1; },
    // Hunt points this player just dealt, for the bar everyone sees.
    dealt(amount) { points += amount; },
    takeBurrows() { const list = burrows; burrows = []; return list; },
    // Her own HP keeps a reserve until the service says she burrowed, so a strong
    // hit on a nearly empty bar still counts in full. The HUD shows bar.
    get bar() { return frame?.bar ?? 1; },
    hp: maxHp => Math.max(.4, frame?.bar ?? 1) * maxHp,
    // Called for each enemy on every game step. The queen only ever moves with the
    // service: without it she stands still.
    follow(enemy, dt, ms) {
      if (enemy !== boss) return false;
      if (!live()) { boss.updateView(ms, g.time); return true; }
      if (phasesDone < frame.phase - 1 && watching() && !(boss.busyUntil > g.time)) {
        native.cast(boss, -1 - phasesDone, 1, spot(frame.target));
        phasesDone++;
      }
      // Back from a pause or a hidden tab: she has long moved on.
      if (Math.hypot(boss.x - boss.netX, boss.y - boss.netY) > 500 && !(boss.busyUntil > g.time)) { boss.x = boss.netX; boss.y = boss.netY; }
      g.followHost(boss, dt);
      boss.updateView(ms, g.time);
      return true;
    },
    // Called on every drawn frame, also while the player's own game is paused.
    update(dt) {
      if (destroyed) return;
      if (run.finished || run.closed) return destroy();
      const at = clock();
      wait(at);
      // Levels gained while a chest was open are offered as soon as it closes.
      if (g.state === "playing" && g.pendingLevelUps > 0 && !g.player.dead && !g.banking) g.openLevelUp();
      if (at - pickedAt >= PICK_MS) { pickedAt = at; pick(); }
      for (const person of people.values()) {
        const { avatar, label } = person;
        if (!avatar) continue;
        avatar.update(dt);
        if (avatar.player) {
          const dead = person.state === ARENA_DEAD;
          if (dead && !avatar.player.dead) avatar.player.die();
          else if (!dead && avatar.player.dead) avatar.player.revive();
        }
        label.classList.toggle("away", person.state !== ARENA_ALIVE);
        label.querySelector("span").style.width = Math.round(person.hp * 100) + "%";
        native.place(avatar);
      }
      native.frame?.();
      send(at);
    },
    drawMinimap(ctx, project, scale) {
      ctx.save();
      ctx.strokeStyle = "#ffffff"; ctx.lineWidth = 1.5 * scale;
      // The party goes on top of the crowd: larger, in its own colour, with a white rim.
      for (const mate of [false, true]) for (const person of people.values()) {
        if (person.mate !== mate || !person.seen || person.state === ARENA_DEAD) continue;
        const [x, y] = project(person.x, person.y);
        ctx.fillStyle = mate ? "#3fbf4d" : "#8fd6ff";
        ctx.beginPath(); ctx.arc(x, y, (mate ? 3.6 : 1.8) * scale, 0, Math.PI * 2); ctx.fill();
        if (mate) ctx.stroke();
      }
      ctx.restore();
    },
  };
}
