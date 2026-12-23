// The shared world boss map: the packets, Maya's server-side behaviour, her
// bar and bonus, and the socket in the battle service.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { WebSocket } from "ws";
import * as P from "../ro-survivors-frontend-2026-12-02/standalone-world-boss-arena-protocol.js";
import { createWorldBossArena, arenaWalkable } from "../server/world-boss-arena.mjs";
import { PARTY_HEAL_RANGE } from "../ro-survivors-frontend-2026-12-02/standalone-party-healing.js";
import { createWorldBoss } from "../server/world-boss.mjs";
import { createPartyServer } from "../server/party-server.mjs";

const NOON = Date.UTC(2026, 11, 22, 4, 5);
const look = { job: "knight", gender: "m", hair: 1, hairColor: 0, cloth: 0, equip: {} };
const HOME = { x: P.ARENA_HOME[0] * P.ARENA_CELL, y: P.ARENA_HOME[1] * P.ARENA_CELL };

function setup({ cap = 100, maxMaps = 10, firstPool = 90000, random = Math.random } = {}) {
  const clock = { at: NOON };
  const worldBoss = createWorldBoss({ mode: "world", startMinute: 0, now: () => clock.at, times: "always", minutes: 30, firstPool });
  const arena = createWorldBossArena({ worldBoss, now: () => clock.at, random, cap, maxMaps });
  const enter = (key, name = key, token = null) => {
    const client = { texts: [], frames: [], closed: null };
    const result = arena.join({ key, token, profile: { name, look },
      send: data => typeof data === "string" ? client.texts.push(JSON.parse(data)) : client.frames.push(P.decodeArenaFrame(data)),
      close: reason => { client.closed = reason; if (client.player) arena.leave(client.player); } });
    client.player = result.player; client.error = result.error;
    client.at = (x, y, extra = {}) => arena.input(client.player, { x, y, face: 0, state: 0, hp: 1, points: 0, ...extra });
    client.of = type => client.texts.filter(m => m.t === type);
    return client;
  };
  const run = (ticks, each) => { for (let i = 0; i < ticks; i++) { clock.at += P.ARENA_TICK_MS; each?.(i); arena.tick(); } };
  return { clock, worldBoss, arena, enter, run };
}

test("packets survive a round trip and reject malformed data", () => {
  const rows = [{ slot: 99, x: 5184, y: 4320, face: 7, state: 2, hp: .5 }, { slot: 0, x: 0, y: 9599, face: 0, state: 1, hp: 0 }];
  const data = P.encodeArenaFrame({ x: 5000, y: 4000, bar: .25, share: .5, phase: 3, hidden: true, active: true, target: 99, players: 100, rows });
  assert.equal(data.length, 14 + 2 * 7);
  const frame = P.decodeArenaFrame(data);
  assert.deepEqual([frame.x, frame.y, frame.phase, frame.hidden, frame.active, frame.target, frame.players], [5000, 4000, 3, true, true, 99, 100]);
  assert.ok(Math.abs(frame.bar - .25) < 1e-4 && Math.abs(frame.share - .5) < 1e-4);
  assert.deepEqual(frame.rows.map(({ hp, ...row }) => row), rows.map(({ hp, ...row }) => row));
  assert.equal(P.decodeArenaFrame(data.slice(0, -1)), null);
  // A Node buffer is a window into a larger pool.
  const input = P.decodeArenaInput(Buffer.from(P.encodeArenaInput({ x: 10, y: 20, face: 3, state: 1, hp: 1, points: 123.45 })));
  assert.deepEqual(input, { x: 10, y: 20, face: 3, state: 1, hp: 1, points: 123.4 });
  assert.equal(P.decodeArenaInput(new Uint8Array(11)), null);
  assert.deepEqual(P.validArenaAct(["bash", 5, [1, 2, 99999 % 65536]]), ["bash", 5, [1, 2, 1000]]);
  for (const bad of [["<b>", 1, 0], ["bash", 0, 0], ["bash", 1, [1, 2]], ["bash", 1, "x"], "bash", ["bash", 1, [-1, 0, 0]]]) assert.equal(P.validArenaAct(bad), null);
});

test("the arena's skill table matches Maya's skills in the game", () => {
  const main = readFileSync(new URL("../ro-survivors-frontend-2026-12-02/build/main-B5fPZH1M.js", import.meta.url), "utf8");
  const line = main.split("\n").find(text => /^  maya:\[K\(/.test(text));
  const skills = [...line.matchAll(/K\("[^"]+",(\d+),(\d+),/g)].map(([, cd, range]) => [Number(cd), Number(range)]);
  assert.deepEqual(P.ARENA_SKILLS.map(({ cd, range }) => [cd, range]), skills);
  const gates = [...line.matchAll(/antQueenFrom\((\d)/g)].map(match => Number(match[1]));
  assert.deepEqual(P.ARENA_SKILLS.map(skill => skill.phase).filter(phase => phase > 1), gates);
});

test("a hundred players share one map and the next one opens another", () => {
  const { arena, enter } = setup();
  const crowd = Array.from({ length: 100 }, (_, i) => enter("anon:" + i));
  assert.equal(new Set(crowd.map(c => c.player.slot)).size, 100);
  assert.deepEqual(arena.status(), { cap: 100, maps: 1, players: 100 });
  const extra = enter("anon:extra");
  assert.equal(extra.player.map, 2);
  // A free seat on the busiest map is filled before the quiet one.
  arena.leave(crowd[7].player);
  const late = enter("anon:late");
  assert.deepEqual([late.player.map, late.player.slot], [1, 7]);
  arena.leave(extra.player);
  assert.equal(arena.status().maps, 1);
});

test("the roster stays right when a seat is reused within one tick", () => {
  const { arena, enter, run } = setup();
  const a = enter("anon:a"), b = enter("anon:b"), names = client => {
    const map = new Map();
    for (const m of client.texts) {
      for (const [slot, name] of m.players ?? m.p ?? []) map.set(slot, name);
      for (const slot of m.s ?? []) map.delete(slot);
    }
    return [...map.values()].sort();
  };
  run(1);
  arena.leave(b.player);
  const c = enter("anon:c"), d = enter("anon:d");
  arena.leave(c.player);
  const e = enter("anon:e");
  run(1);
  assert.deepEqual(names(a), ["anon:d", "anon:e"]);
  assert.deepEqual(names(d), ["anon:a", "anon:e"]);
  assert.deepEqual(names(e), ["anon:a", "anon:d"]);
  assert.ok(!JSON.stringify(e.texts).includes('"key"'), "player keys are never shared");
});

test("Maya chases inside her chamber, casts for everyone, and ignores the dead", () => {
  const { enter, run, arena } = setup();
  const a = enter("anon:a"), b = enter("anon:b");
  const spot = { x: HOME.x - 500, y: HOME.y + 60 };
  assert.ok(arenaWalkable(spot.x, spot.y));
  run(100, () => { a.at(spot.x, spot.y); b.at(spot.x + 10, spot.y, { state: P.ARENA_DEAD }); });
  const last = a.frames.at(-1);
  assert.equal(last.target, a.player.slot);
  assert.ok(Math.hypot(last.x - spot.x, last.y - spot.y) < 300, "she walked to the living player");
  const casts = a.of("cast");
  assert.ok(casts.length >= 3);
  assert.deepEqual(casts, b.of("cast"), "everyone sees the same casts");
  assert.ok(casts.every(c => c.i < 4 && c.to[0] === a.player.slot), "no eggs or charge in phase one");
  assert.ok(arenaWalkable(108 * 32, 156 * 32));
  // Far down a tunnel nobody can pull her out.
  run(100, () => { a.at(108 * 32, 156 * 32); b.at(108 * 32, 156 * 32, { state: P.ARENA_DEAD }); });
  const { maya } = arena.maps.get(1);
  assert.equal(a.frames.at(-1).target, P.ARENA_NO_TARGET);
  assert.ok(Math.hypot(maya.x - HOME.x, maya.y - HOME.y) < 40, "she went home");
});

test("a crowd draws several tremors at once", () => {
  const { enter, run } = setup();
  const crowd = Array.from({ length: 60 }, (_, i) => enter("anon:" + i));
  run(150, () => crowd.forEach((c, i) => c.at(HOME.x - 200 + i * 4, HOME.y + 40)));
  const tremors = crowd[0].of("cast").filter(c => c.i === 1);
  assert.ok(tremors.length && tremors.every(c => c.to.length === 5 && new Set(c.to).size === 5));
});

test("the dashboard sets how often she casts, how many she aims at, and her bar", () => {
  const casts = {};
  for (const casting of [50, 200]) {
    let seed = 7;
    const random = () => (seed = seed * 16807 % 2147483647) / 2147483647;
    const { worldBoss, enter, run } = setup({ random });
    const { rules, version } = worldBoss.manage("operator", { mode: "read" });
    assert.equal(worldBoss.manage("operator", { mode: "now", version, rules: { ...rules, casting, spread: 5, spreadMax: 8, bar: 400 } }).error, undefined);
    const crowd = Array.from({ length: 60 }, (_, i) => enter("anon:" + i));
    run(300, () => crowd.forEach((c, i) => c.at(HOME.x - 200 + i * 4, HOME.y + 40)));
    const all = crowd[0].of("cast"), tremors = all.filter(c => c.i === 1);
    casts[casting] = all.length;
    assert.ok(tremors.length && tremors.every(c => c.to.length === 8 && new Set(c.to).size === 8));
    // One fighter needs four solo bars. Two seconds of points count at once.
    const one = crowd[0], before = one.frames.at(-1).bar;
    one.at(HOME.x, HOME.y, { points: 400 });
    run(1);
    assert.ok(Math.abs(before - one.frames.at(-1).bar - .1) < .001, `${before} ${one.frames.at(-1).bar}`);
  }
  assert.ok(casts[200] > casts[50] * 2, JSON.stringify(casts));
});

test("her bar takes no more from one fighter than the dashboard's highest rate", () => {
  const { worldBoss, enter, run } = setup();
  const { rules, version } = worldBoss.manage("operator", { mode: "read" });
  worldBoss.manage("operator", { mode: "now", version, rules: { ...rules, rateFirst: 100, rateMax: 100 } });
  const one = enter("anon:one");
  run(30, () => one.at(HOME.x, HOME.y));
  const before = one.frames.at(-1).bar;
  one.at(HOME.x, HOME.y, { points: 400 });
  run(1);
  assert.ok(Math.abs(before - one.frames.at(-1).bar - .2) < .001, "two seconds of 100 points");
});

test("her bar scales with the fighters and pays each one a fifth of their part", () => {
  const { clock, arena, enter, run } = setup();
  const a = enter("anon:a"), b = enter("anon:b"), idle = enter("anon:idle");
  let points = 0;
  const step = () => { points += 25; a.at(HOME.x, HOME.y + 60, { points }); b.at(HOME.x, HOME.y + 60, { points: points / 5 }); idle.at(HOME.x, HOME.y + 60); };
  run(1, step);
  while (!a.of("burrow").length && clock.at < NOON + 60000) run(1, step);
  const [first] = a.of("burrow"), [second] = b.of("burrow");
  // Two fighters: a bar of about two thousand points between them.
  const total = (first.bonus + second.bonus) / P.ARENA_BONUS_SHARE;
  assert.ok(Math.abs(total - 2000) < 60, String(total));
  assert.ok(Math.abs(first.bonus / second.bonus - 5) < .2);
  assert.equal(idle.of("burrow")[0].bonus, 0);
  run(1);
  assert.equal(a.frames.at(-1).hidden, true);
  assert.equal(a.frames.at(-1).bar, 1);
  run(12, step);
  assert.equal(a.frames.at(-1).hidden, false);
  // Impossible damage cannot empty the bar in one packet.
  const before = arena.maps.get(1).maya.bar;
  a.at(HOME.x, HOME.y + 60, { points: 1e6 });
  assert.ok(before - arena.maps.get(1).maya.bar <= .31);
});

test("phases follow the shared pool, and the end reaches everyone once", () => {
  const { clock, worldBoss, arena, enter, run } = setup({ firstPool: 3000 });
  const a = enter("anon:a");
  const report = (seq, points) => worldBoss.report({ key: "anon:a", name: "a", job: "knight", run: "run-0001", seq, points });
  let seq = 0;
  const pool = worldBoss.view().event.max;
  while (worldBoss.view().event.share > .3) { clock.at += 2000; report(++seq, 1e6); }
  run(6, () => a.at(HOME.x, HOME.y + 60));
  assert.equal(a.frames.at(-1).phase, 3);
  assert.ok(pool > 0);
  while (worldBoss.view().active) { clock.at += 2000; report(++seq, 1e6); }
  run(10, () => a.at(HOME.x, HOME.y + 60));
  assert.deepEqual(a.of("event"), [{ t: "event", result: "defeated" }]);
  assert.equal(enter("anon:b").error, "closed");
  assert.equal(a.closed, null);
  run(320, () => a.closed ?? a.at(HOME.x, HOME.y + 60));
  assert.equal(a.closed, "ended");
  assert.equal(arena.status().maps, 0);
});

test("nearby players update on every tick and distant ones twice a second", () => {
  const { enter, run } = setup();
  const a = enter("anon:a"), near = enter("anon:near"), far = enter("anon:far");
  const spots = [];
  for (let y = 0; y < 300 && spots.length < 4; y++) for (let x = 0; x < 300 && spots.length < 4; x++)
    if (arenaWalkable(x * 32, y * 32) && Math.hypot(x * 32 - HOME.x, y * 32 - HOME.y) > P.ARENA_NEAR_RANGE + 200) spots.push([x * 32, y * 32]);
  let i = 0;
  const move = () => { i++; a.at(HOME.x, HOME.y + 60); near.at(HOME.x + i % 20, HOME.y + 60); far.at(...spots[i % 4]); };
  run(10, move);
  a.frames.length = 0;
  run(20, move);
  const seen = slot => a.frames.filter(f => f.rows.some(r => r.slot === slot)).length;
  assert.equal(seen(near.player.slot), 20);
  assert.equal(seen(far.player.slot), 4);
});

test("a party gets seats on one map even when the busiest one is nearly full", () => {
  const { clock, arena, enter } = setup({ cap: 5 });
  for (let i = 0; i < 3; i++) enter("anon:" + i);
  // Two seats are free, so three friends open a map of their own.
  const { tickets } = arena.reserve("room-a", 3);
  assert.equal(new Set(tickets).size, 3);
  assert.equal(arena.status().maps, 2);
  const [a, b] = tickets.slice(0, 2).map((token, i) => enter("anon:party" + i, "p" + i, token));
  assert.deepEqual([a.player.map, b.player.map], [2, 2]);
  // Strangers fill the busiest map, then the free seats beside the party, never the held one.
  assert.deepEqual(Array.from({ length: 5 }, (_, i) => enter("anon:solo" + i).player.map), [1, 1, 2, 2, 3]);
  const c = enter("anon:party2", "p2", tickets[2]);
  assert.equal(c.player.map, 2);
  assert.equal(arena.maps.get(2).players.size, 5);
  // A party that fits joins the crowd.
  const pair = arena.reserve("room-b", 2).tickets.map((token, i) => enter("anon:pair" + i, "q" + i, token));
  assert.deepEqual(pair.map(p => p.player.map), [3, 3]);
  // A seat nobody came for is given back after two minutes.
  const late = arena.reserve("room-c", 2).tickets;
  assert.equal(arena.unused(late[0]), true);
  clock.at += 121000;
  assert.equal(arena.unused(late[0]), false);
  assert.deepEqual([enter("anon:x"), enter("anon:y")].map(p => p.player.map), [3, 3]);
  assert.equal(enter("anon:late", "late", late[0]).player.map, 4, "a late ticket still finds a seat");
});

test("a party that does not fit anywhere is refused as a whole", () => {
  const { arena, enter, run } = setup({ cap: 3, maxMaps: 2 });
  for (let i = 0; i < 2; i++) enter("anon:" + i);
  assert.equal(arena.reserve("room-a", 2).tickets.length, 2);
  assert.deepEqual(arena.reserve("room-b", 2), { error: "full" });
  // Departing again replaces the party's own seats instead of piling them up.
  for (let i = 0; i < 5; i++) assert.equal(arena.reserve("room-a", 2).tickets.length, 2);
  assert.equal(arena.status().maps, 2);
  // An empty map goes away once nobody is expected any more.
  run(1210);
  assert.equal(arena.status().maps, 1);
});

test("a party member comes back to the same map after losing the connection", () => {
  const { clock, arena, enter } = setup({ cap: 3 });
  const { tickets } = arena.reserve("room", 2);
  const a = enter("anon:a", "a", tickets[0]), b = enter("anon:b", "b", tickets[1]);
  enter("anon:solo");
  arena.leave(a.player);
  assert.equal(enter("anon:next").player.map, 2, "the seat waits for its owner");
  assert.equal(enter("anon:a", "a", tickets[0]).player.map, 1);
  // Going home gives the seat up at once.
  arena.leave(b.player, true);
  assert.equal(enter("anon:other").player.map, 1);
  // A service restart forgets the ticket. The player still gets in.
  clock.at += 1000;
  assert.ok(enter("anon:stranger", "s", "x".repeat(32)).player);
});

test("party members know each other, and see each other from anywhere", () => {
  const { arena, enter, run } = setup();
  const stranger = enter("anon:s"), { tickets } = arena.reserve("room", 3);
  const a = enter("anon:a", "a", tickets[0]);
  run(1);
  const b = enter("anon:b", "b", tickets[1]);
  run(1);
  const c = enter("anon:c", "c", tickets[2]), other = enter("anon:o");
  run(1);
  assert.equal(stranger.of("welcome")[0].mates, undefined);
  assert.ok(stranger.of("join").every(m => !("mates" in m)), "strangers are not told who is together");
  assert.deepEqual(a.of("welcome")[0].mates, []);
  assert.deepEqual(a.of("join").map(m => m.mates), [[b.player.slot], [c.player.slot]]);
  assert.deepEqual(b.of("welcome")[0].mates, [a.player.slot]);
  assert.deepEqual(c.of("welcome")[0].mates, [a.player.slot, b.player.slot]);
  assert.ok(!tickets.some(token => JSON.stringify([stranger, a, b, c].map(p => p.texts)).includes(token)), "tickets stay private");
  // Far away: a friend moves on every tick, a stranger twice a second.
  const spots = [];
  for (let y = 0; y < 300 && spots.length < 4; y++) for (let x = 0; x < 300 && spots.length < 4; x++)
    if (arenaWalkable(x * 32, y * 32) && Math.hypot(x * 32 - HOME.x, y * 32 - HOME.y) > P.ARENA_NEAR_RANGE + 200) spots.push([x * 32, y * 32]);
  let i = 0;
  const move = () => { i++; a.at(HOME.x, HOME.y + 60); b.at(...spots[i % 4]); other.at(...spots[(i + 1) % 4]); };
  run(10, move);
  a.frames.length = 0;
  run(20, move);
  const seen = slot => a.frames.filter(f => f.rows.some(r => r.slot === slot)).length;
  assert.equal(seen(b.player.slot), 20);
  assert.equal(seen(other.player.slot), 4);
});

test("heals and buffs reach the party on the same map and nobody else", () => {
  assert.equal(P.ARENA_HELP_RANGE, PARTY_HEAL_RANGE);
  const { arena, enter } = setup();
  const { tickets } = arena.reserve("room", 3), stranger = enter("anon:s");
  const [a, b, c] = tickets.map((token, i) => enter("anon:p" + i, "p" + i, token));
  for (const p of [stranger, a, b, c]) p.at(HOME.x, HOME.y);
  const helped = p => p.of("help").flatMap(m => m.a);
  const id = crypto.randomUUID(), potion = { src: "potion_pitcher", potion: { id, to: c.player.slot, amount: 50, regen: 0 } };
  const bless = { src: "blessing", buffs: [["blessing", .3, 20], ["castHaste", 99, 9999]] };
  assert.equal(arena.help(a.player, [{ src: "heal", heal: 120 }, bless, potion]), true);
  const clean = { src: "blessing", buffs: [["blessing", .3, 20], ["castHaste", 3, 120]] };
  assert.deepEqual(helped(b), [{ src: "heal", heal: 120 }, clean]);
  assert.deepEqual(b.of("help")[0].x, HOME.x);
  assert.deepEqual(helped(c), [{ src: "heal", heal: 120 }, clean, potion], "a potion only goes to its target");
  assert.deepEqual([helped(a), helped(stranger)], [[], []]);
  // Fallen, paused and distant members get nothing.
  b.at(HOME.x, HOME.y, { state: P.ARENA_DEAD }); c.at(HOME.x, HOME.y, { state: P.ARENA_BUSY });
  arena.help(a.player, [{ src: "heal", heal: 1 }]);
  assert.deepEqual([b.of("help").length, c.of("help").length], [1, 1]);
  // A stranger has no party to help. Only a malformed list closes the connection.
  assert.equal(arena.help(stranger.player, [{ src: "heal", heal: 1 }]), true);
  assert.equal(arena.help(a.player, "heal"), false);
  for (const bad of [null, [], {}, { src: "heal" }, { src: "__proto__", heal: 1 }, { src: "heal", heal: -1 }, { src: "heal", heal: "9" }, { src: "heal", heal: 1e10 },
    { src: "blessing", buffs: [["immune", 1, 9]] }, { src: "blessing", buffs: [["blessing", 1]] }, { src: "sanctuary", heal: 1, area: [1, 2] }, { ...potion, potion: { ...potion.potion, to: 100 } }])
    assert.equal(P.validArenaHelp(bad), null, JSON.stringify(bad));
  assert.deepEqual(P.validArenaHelp({ src: "sanctuary", heal: 5, area: [1, 2, 3], extra: 1 }), { src: "sanctuary", heal: 5, area: [1, 2, 3] });
});

test("a member who fell gets a new ticket for the map the party is still on", () => {
  const { clock, arena, enter } = setup({ cap: 3 });
  const { tickets } = arena.reserve("room", 2), [a, b] = tickets.map((token, i) => enter("anon:p" + i, "p" + i, token));
  assert.deepEqual(arena.renew("other"), { error: "closed" }, "this party never set out");
  assert.equal(arena.playing(tickets[1]), true);
  arena.leave(b.player, true);
  assert.equal(arena.playing(tickets[1]), false);
  const { ticket } = arena.renew("room", tickets[1]);
  assert.equal(arena.unused(ticket), true); assert.equal(arena.unused(tickets[1]), false);
  // The new seat is held, so strangers cannot take it. A repeat replaces it.
  const last = arena.renew("room", ticket).ticket;
  assert.equal(enter("anon:s1").player.map, 1);
  assert.equal(enter("anon:s2").player.map, 2, "the third seat waits for the member");
  const again = enter("anon:p1", "p1", last);
  assert.equal(again.player.map, 1); assert.equal(again.player.party, a.player.party);
  assert.deepEqual(again.of("welcome")[0].mates, [a.player.slot]);
  // No room beside the friend: refused, instead of landing on another map.
  arena.leave(again.player, true);
  assert.equal(enter("anon:s3").player.map, 1);
  assert.deepEqual(arena.renew("room", last), { error: "full" });
  // Leaving the party for good returns a held seat at once.
  arena.leave(a.player, true);
  const spare = arena.renew("room", tickets[0]).ticket;
  arena.release(spare); arena.release("unknown");
  assert.equal(enter("anon:s4").player.map, 1);
  clock.at += 30 * 60000;
  assert.deepEqual(arena.renew("room", last), { error: "closed" });
});

test("the battle service serves the arena, replaces a second tab, and refuses bad hellos", async t => {
  const sharedBoss = createWorldBoss({ mode: "world", times: "always", minutes: 60 });
  const service = createPartyServer({ sharedBoss, sharedBossArena: createWorldBossArena({ worldBoss: sharedBoss }) });
  const url = await service.listen();
  t.after(() => service.close());
  const view = await fetch(url + "/shared-boss").then(r => r.json());
  assert.deepEqual(view.arena, { cap: 100, maps: 0, players: 0 });
  const open = hello => new Promise((resolve, reject) => {
    const ws = new WebSocket(url.replace("http", "ws") + "/shared-boss/socket", { origin: "http://localhost:1" });
    const client = { ws, texts: [], frames: 0, closed: new Promise(done => ws.on("close", (code, reason) => done(String(reason)))) };
    ws.on("open", () => ws.send(JSON.stringify(hello)));
    ws.on("message", (raw, binary) => {
      if (binary) { client.frames++; return; }
      const m = JSON.parse(raw); client.texts.push(m); if (m.t === "welcome" || m.t === "error") resolve(client);
    });
    ws.on("error", reject);
  });
  const hello = (id, name) => ({ t: "hello", v: P.ARENA_PROTOCOL, kind: "anon", id, profile: { name, look } });
  const id = "a".repeat(20);
  const first = await open(hello(id, "First"));
  assert.equal(first.texts[0].me, 0);
  first.ws.send(P.encodeArenaInput({ ...HOME, face: 0, state: 0, hp: 1, points: 0 }));
  const second = await open(hello("b".repeat(20), "Second"));
  second.ws.send(P.encodeArenaInput({ ...HOME, face: 0, state: 0, hp: 1, points: 0 }));
  first.ws.send(JSON.stringify({ t: "acts", a: [["bash", 5, "m"]] }));
  await new Promise(resolve => setTimeout(resolve, 900));
  assert.ok(first.frames > 4);
  first.ws.send(JSON.stringify({ t: "acts", a: [["bash", 5, "m"]] }));
  await new Promise(resolve => setTimeout(resolve, 300));
  assert.deepEqual(second.texts.find(m => m.t === "acts")?.a, [[0, "bash", 5, "m"]]);
  const again = await open(hello(id, "First"));
  assert.equal(await first.closed, "replaced");
  assert.equal(service && (await fetch(url + "/health").then(r => r.json())).sharedBossArena.players, 2);
  for (const [bad, error] of [[{ ...hello(id, "x"), v: 9 }, "version"], [hello("short", "Name"), "bad_request"], [hello("c".repeat(20), "<b>"), "bad_request"]])
    assert.equal((await open(bad)).texts[0].error, error);
  again.ws.close(); second.ws.close();
});

test("a burst after a network stall keeps the seat, a flood does not", async t => {
  const sharedBoss = createWorldBoss({ mode: "world", times: "always", minutes: 60 });
  const service = createPartyServer({ sharedBoss, sharedBossArena: createWorldBossArena({ worldBoss: sharedBoss }) });
  const url = await service.listen();
  t.after(() => service.close());
  const ws = new WebSocket(url.replace("http", "ws") + "/shared-boss/socket", { origin: "http://localhost:1" });
  const closed = new Promise(done => ws.on("close", (code, reason) => done(String(reason))));
  await new Promise(resolve => {
    ws.on("open", () => ws.send(JSON.stringify({ t: "hello", v: P.ARENA_PROTOCOL, kind: "anon", id: "a".repeat(20), profile: { name: "First", look } })));
    ws.on("message", (raw, binary) => { if (!binary && JSON.parse(raw).t === "welcome") resolve(); });
  });
  const input = P.encodeArenaInput({ ...HOME, face: 0, state: 0, hp: 1, points: 0 });
  const players = () => fetch(url + "/health").then(r => r.json()).then(v => v.sharedBossArena.players);
  // Twenty seconds of a player's messages at once: ten inputs and three skill lists a second.
  for (let i = 0; i < 20; i++) {
    for (let k = 0; k < 10; k++) ws.send(input);
    for (let k = 0; k < 3; k++) ws.send(JSON.stringify({ t: "acts", a: [["bash", 5, "m"]] }));
  }
  await new Promise(resolve => setTimeout(resolve, 300));
  assert.equal(ws.readyState, WebSocket.OPEN);
  assert.equal(await players(), 1);
  for (let i = 0; i < 1000; i++) ws.send(input);
  assert.equal(await closed, "rate");
  assert.equal(await players(), 0);
});
