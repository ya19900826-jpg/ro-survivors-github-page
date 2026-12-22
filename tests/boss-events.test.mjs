// The world boss (世界王) and the dungeon boss (副本王) are two separate events in
// one battle service: own timetable, pool, standings, rewards, saves and settings.
import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createWorldBoss } from "../server/world-boss.mjs";
import { createGuildWar } from "../server/guild-war.mjs";
import { createWorldBossArena } from "../server/world-boss-arena.mjs";
import { createPartyServer } from "../server/party-server.mjs";
import { BOSS_MODES, worldBossWindow, worldBossLastHitItem } from "../ro-survivors-frontend-2026-12-02/standalone-world-boss-protocol.js";
import { bossTitle, createWorldBossRun, mayaPrizesHtml, mountWorldBossTicker, saveMayaRewards, worldBossPanelHtml, worldBossResultHtml, worldBossServer } from "../ro-survivors-frontend-2026-12-02/standalone-world-boss.js";

const zh = (es, en, text) => text, MINUTE = 6e4, NOON = Date.parse("2026-12-22T12:00:00+08:00");
const PID = "player-aaaaaaaaaaaa", who = { kind: "anon", id: PID, name: "測試", job: "knight" };

test("the world boss hits three times as hard as the dungeon boss and is half as big again", () => {
  const { world, dungeon } = BOSS_MODES;
  assert.deepEqual([world.attack, world.size, dungeon.attack, dungeon.size], [3, 1.5, 1, 1]);
});

test("the world boss opens at half past, the dungeon boss on the hour, never together", () => {
  let now = NOON;
  const world = createWorldBoss({ mode: "world", now: () => now }), dungeon = createWorldBoss({ now: () => now });
  for (let minute = 0; minute < 180; minute++) {
    now = NOON + minute * MINUTE;
    assert.equal(dungeon.view().active, minute % 60 < 30, "dungeon at " + minute);
    assert.equal(world.view().active, minute % 60 >= 30, "world at " + minute);
  }
  const later = NOON + 180 * MINUTE;
  now = later;
  assert.equal(world.view().next, later + 30 * MINUTE);
  assert.equal(dungeon.view().next, later + 60 * MINUTE);
  const { current, next } = worldBossWindow(NOON + 45 * MINUTE, { startMinute: 30 });
  assert.deepEqual([current.startsAt, current.endsAt, next.startsAt], [NOON + 30 * MINUTE, NOON + 60 * MINUTE, NOON + 90 * MINUTE]);
  // The timetable a manager sees is the one that runs, also once it is saved again.
  const settings = world.manage("operator", { mode: "read" });
  assert.deepEqual([settings.rules.interval, settings.rules.startMinute], [60, 30]);
  assert.equal(world.manage("operator", { mode: "now", version: settings.version, rules: { ...settings.rules, duration: 20 } }).error, undefined);
  now = later + 31 * MINUTE;
  assert.equal(world.view().active, true);
  now = later + 51 * MINUTE;
  assert.equal(world.view().active, false);
  assert.throws(() => createWorldBoss({ mode: "world", startMinute: 60 }), /start minute/);
});

test("one service runs both without mixing points, claims, streams, settings or saves", async t => {
  const dir = mkdtempSync(join(tmpdir(), "boss-events-"));
  let now = NOON + 40 * MINUTE;
  const files = { world: join(dir, "shared-boss.json"), dungeon: join(dir, "world-boss.json") };
  const make = mode => createWorldBoss({ mode, now: () => now, file: files[mode], minutes: 60, firstPool: 1000 });
  const sharedBoss = make("world"), worldBoss = make("dungeon"), origin = "https://admin.example.test";
  const app = createPartyServer({ worldBoss, sharedBoss, sharedBossArena: createWorldBossArena({ worldBoss: sharedBoss, now: () => now }),
    guildWar: { arena: createGuildWar({ now: () => now }), adminOrigin: origin, redeemAdmin: () => "operator" } });
  t.after(async () => { await app.close(); rmSync(dir, { recursive: true, force: true }); });
  const base = await app.listen();
  const post = (path, body, from = "http://127.0.0.1:8765") => fetch(base + path, { method: "POST", headers: { "content-type": "application/json", origin: from }, body: JSON.stringify(body) }).then(r => r.json());
  const before = await fetch(base + "/world-boss").then(r => r.json());
  assert.equal(before.arena, undefined);
  now += 10 * MINUTE;
  const state = await post("/shared-boss", who);
  assert.deepEqual(state.arena, { cap: 100, maps: 0, players: 0 });
  const hit = await post("/shared-boss", { ...who, run: "run-shared-0001", seq: 1, points: 300, eventId: state.event.id });
  assert.equal(hit.report.accepted, 300);
  assert.equal(hit.event.left, 700);
  const other = await post("/world-boss", who);
  assert.deepEqual([other.event.left, other.event.players, other.me?.points ?? 0], [1000, 0, 0]);
  // Settings: closing one leaves the other open.
  const settings = await post("/world-boss/control", { mode: "read", pass: randomUUID() }, origin);
  await post("/world-boss/control", { mode: "now", version: settings.version, rules: { ...settings.rules, enabled: false }, confirmCancel: settings.event.id, pass: randomUUID() }, origin);
  assert.equal((await fetch(base + "/world-boss").then(r => r.json())).active, false);
  assert.equal((await fetch(base + "/shared-boss").then(r => r.json())).active, true);
  // Each stream carries its own event.
  for (const [path, active] of [["/shared-boss", true], ["/world-boss", false]]) {
    const response = await fetch(base + path + "/stream", { headers: { origin: "http://127.0.0.1:8765" } }), reader = response.body.getReader();
    let text = "";
    while (!/event: state\ndata: .*\n\n/.test(text)) text += new TextDecoder().decode((await reader.read()).value);
    await reader.cancel();
    assert.equal(JSON.parse(text.match(/event: state\ndata: (.*)\n/)[1]).active, active);
  }
  sharedBoss.save(); worldBoss.save();
  assert.ok(existsSync(files.world) && existsSync(files.dungeon));
  assert.equal(make("world").view("anon:" + PID).me.points, 300);
  assert.equal(make("dungeon").view("anon:" + PID).me?.points ?? 0, 0);
});

test("titles, addresses, rewards and local claims follow the event", async t => {
  assert.equal(bossTitle("world", zh), "世界王：蟻后");
  assert.equal(bossTitle("dungeon", zh), "副本王：蟻后");
  const config = async () => ({ enabled: true, serverUrl: "https://battle.example/" });
  assert.equal(await worldBossServer(config), "https://battle.example/world-boss");
  assert.equal(await worldBossServer(config, "world"), "https://battle.example/shared-boss");
  const view = { now: NOON, active: false, next: NOON + 30 * MINUTE, event: null, timetable: { enabled: true, schedule: "repeat", interval: 60, startMinute: 30, duration: 30, days: 127, times: ["12:30"] } };
  assert.match(worldBossPanelHtml(view, { text: zh, escape: s => s, mode: "world" }), /每小時 30 分 · 每場 30 分鐘/);
  assert.match(worldBossPanelHtml({ ...view, timetable: { ...view.timetable, startMinute: 0 } }, { text: zh, escape: s => s }), /每小時整點 · 每場 30 分鐘/);
  assert.match(worldBossPanelHtml({ ...view, disabled: true }, { text: zh, escape: s => s, mode: "world" }), /世界王目前未開放/);
  for (const mode of ["world", "dungeon"]) {
    const { lastHitCard, rankLimit } = BOSS_MODES[mode].rewards, html = mayaPrizesHtml(zh, undefined, mode);
    assert.match(html, new RegExp(`前 ${rankLimit} 名`));
    assert.match(html, new RegExp(`蟻后卡片 ${lastHitCard * 100}%`));
  }
  assert.equal(worldBossLastHitItem(() => .1, .2), 4146);
  assert.equal(worldBossLastHitItem(() => .1, .05), 2234);

  // The same player may claim a rank reward in each event.
  const kept = new Map();
  const old = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: k => kept.get(k) ?? null, setItem: (k, v) => kept.set(k, v) } });
  t.after(() => old ? Object.defineProperty(globalThis, "localStorage", old) : delete globalThis.localStorage);
  const won = { now: NOON, active: false, event: { id: "T202612220400", result: "defeated", left: 0, max: 1, share: 0, endsAt: NOON }, me: { rank: 1, points: 5 } };
  for (const mode of ["world", "dungeon"]) {
    const run = createWorldBossRun({ endpoint: "http://127.0.0.1/x", mode, pid: PID, name: "測試", job: "knight", view: won });
    run.joined = true; run.ended = "defeated";
    run.claimRankReward = async () => ({ rank: 1, id: 2234, quality: 5 });
    let prize = null;
    await saveMayaRewards(run, value => { prize = value; return !!value; });
    assert.equal(prize?.id, 2234, mode);
    assert.match(worldBossResultHtml(run, zh), new RegExp(`<h3>${bossTitle(mode, zh)}</h3>`));
  }
  assert.deepEqual([...kept.keys()].sort(), [`ro-survivors.shared-boss.rank.v1.${PID}`, `ro-survivors.world-boss.rank.v1.${PID}`]);
});

test("the south gate shows a line for each event", () => {
  const node = () => ({ dataset: {}, children: [], hidden: false, textContent: "", append(...n) { this.children.push(...n); }, appendChild(n) { this.children.push(n); }, setAttribute() {}, remove() { this.removed = true; } });
  const root = node(), feeds = {}, said = [];
  const ticker = mountWorldBossTicker({ root, text: zh, doc: { createElement: node }, system: line => said.push(line),
    subscribe: feed => { feeds[feed.mode] = feed; return { close() { feed.closed = true; } }; } });
  const [box] = root.children, lines = box.children, now = Date.now();
  assert.equal(box.hidden, true);
  const open = { now, active: true, next: now + 36e5, event: { id: "e", endsAt: now + 10 * MINUTE, max: 100, left: 50, result: null } };
  feeds.world.onState(open);
  feeds.dungeon.onState({ now, active: false, next: now + 9.5 * MINUTE, event: null });
  assert.equal(box.hidden, false);
  assert.match(lines[0].textContent, /^世界王：蟻后出現中！ 50%/);
  assert.match(lines[1].textContent, /^副本王：蟻后將於 .+ 出現/);
  feeds.dungeon.onNotice({ type: "open", event: "f", startsAt: now, endsAt: now + 30 * MINUTE, max: 200 });
  feeds.world.onNotice({ type: "escaped", at: now });
  assert.match(lines[1].textContent, /^副本王：蟻后出現中！ 100%/);
  assert.match(lines[0].textContent, /^世界王 · 蟻后退回巢穴深處/);
  assert.match(said[0], /^副本王：蟻后出現了/);
  ticker.destroy();
  assert.ok(feeds.world.closed && feeds.dungeon.closed && box.removed);
});

test("both events keep their own public record book and accept only honest loot reports", async t => {
  const dir = mkdtempSync(join(tmpdir(), "boss-history-"));
  let now = NOON + 40 * MINUTE;
  const make = mode => createWorldBoss({ mode, now: () => now, file: join(dir, mode + ".json"), minutes: 60, firstPool: 1000, random: () => 0.99 });
  const app = createPartyServer({ worldBoss: make("dungeon"), sharedBoss: make("world"), now: () => now });
  t.after(async () => { await app.close(); rmSync(dir, { recursive: true, force: true }); });
  const base = await app.listen(), run = "run-history-0001";
  const post = (path, body) => fetch(base + path, { method: "POST", headers: { "content-type": "application/json", origin: "http://127.0.0.1:8765" }, body: JSON.stringify(body) }).then(async r => ({ status: r.status, ...await r.json() }));
  const get = path => fetch(base + path).then(async r => ({ status: r.status, ...await r.json() }));
  const open = await post("/shared-boss", { ...who, trackRun: run });
  assert.equal(open.tracked, true);
  let seq = 0, state = open;
  while (state.event.left > 0) {
    now += MINUTE / 6;
    state = await post("/shared-boss", { ...who, run, seq: ++seq, points: 300, eventId: open.event.id });
    assert.ok(seq < 100);
  }
  const { lastHitReward } = state.report, id = open.event.id;
  const listed = await get("/shared-boss/history");
  assert.deepEqual([listed.total, listed.events[0].id, listed.events[0].result, listed.events[0].lastHit.reward], [1, id, "defeated", lastHitReward]);
  assert.equal((await get("/world-boss/history")).total, 0, "the dungeon boss has its own book");
  const board = await get("/shared-boss/leaderboard?by=lastHits&days=all");
  assert.deepEqual(board.ranking.map(p => [p.name, p.lastHits]), [["測試", 1]]);
  assert.equal((await get("/world-boss/leaderboard")).ranking.length, 0);
  // Reported loot must match a registered run and the draw made by the server.
  const loot = { burrows: 2, drops: [], picked: [], participation: null, rank: null, lastHit: lastHitReward };
  const claim = { kind: "anon", id: PID, eventId: id, run, loot };
  assert.equal((await post("/shared-boss/loot", { ...claim, loot: { ...loot, lastHit: 4146 } })).status, 400);
  assert.equal((await post("/shared-boss/loot", { ...claim, run: "run-history-0002" })).status, 400);
  assert.equal((await post("/world-boss/loot", claim)).status, 400);
  assert.equal((await post("/shared-boss/loot", claim)).status, 200);
  assert.equal((await post("/shared-boss/loot", { ...claim, loot: { ...loot, burrows: 9 } })).status, 400, "a report cannot be rewritten");
  const detail = await get("/shared-boss/history/" + id);
  assert.deepEqual([detail.ranking[0].name, detail.clientLoot.reported], ["測試", 1]);
  assert.ok(!JSON.stringify([listed, board, detail]).includes(PID), "no player identifiers in public");
  for (const path of ["/history?limit=0", "/history?limit=101", "/history?offset=-1", "/leaderboard?by=name", "/leaderboard?days=2"]) assert.equal((await get("/shared-boss" + path)).status, 400, path);
  assert.equal((await get("/shared-boss/history/nothing")).status, 404);
  for (const [path, name, other] of [["/world-boss", "副本王", "世界王"], ["/shared-boss", "世界王", "副本王"]]) {
    const page = await fetch(base + path + "/records"), html = await page.text();
    assert.match(page.headers.get("content-type"), /text\/html/);
    assert.ok(html.includes(name) && !html.includes(other) && !html.includes("{{"));
  }
});

test("a finished hunt from a save without a record book is added once, and records survive a restart", t => {
  const dir = mkdtempSync(join(tmpdir(), "boss-upgrade-")), file = join(dir, "world-boss.json");
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  let now = NOON + MINUTE;
  const start = () => createWorldBoss({ now: () => now, file, firstPool: 1000 });
  let boss = start();
  boss.report({ key: "anon:one", name: "甲", job: "knight", run: "run-upgrade-01", seq: 1, points: 200 });
  now = NOON + 30 * MINUTE;
  boss.tick();
  assert.equal(boss.history.list(10, 0).total, 1);
  boss.save(); boss.history.close();
  const snapshot = readFileSync(file, "utf8");
  rmSync(file + ".history.sqlite");
  writeFileSync(file, snapshot);
  for (let restart = 0; restart < 2; restart++) {
    boss = start();
    assert.deepEqual(boss.history.list(10, 0).events.map(e => e.result), ["escaped"]);
    boss.history.close();
  }
});
