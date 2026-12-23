import test from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createWorldBoss } from "../server/world-boss.mjs";
import { createPartyServer } from "../server/party-server.mjs";
import {
  WORLD_BOSS_MIN_POOL, WORLD_BOSS_POOL_SCALE, WORLD_BOSS_RUN_SECS, WORLD_BOSS_PACE, WORLD_BOSS_FEED_KEEP, WORLD_BOSS_FEED_SHOWN, worldBossWindow, worldBossLastHitItem,
  worldBossPhase, worldBossPoints, worldBossPointsPerSecond, worldBossPointLimit, nextWorldBossPool, validWorldBossRequest,
} from "../ro-survivors-frontend-2026-12-02/standalone-world-boss-protocol.js";
import {
  askWorldBoss, createWorldBossRun, worldBossPlayerId, worldBossPanelHtml, armWorldBossRun, disarmWorldBossRun, claimWorldBossRun,
  worldBossFeedReader, worldBossFeedText, worldBossResultHtml, saveMayaRewards, mayaPrizesHtml,
} from "../ro-survivors-frontend-2026-12-02/standalone-world-boss.js";

// 2026-12-11 12:00 Taiwan time is 04:00 UTC.
const NOON = Date.UTC(2026, 11, 11, 4);
const PID = "player-aaaaaaaaaaaa", OTHER = "player-bbbbbbbbbbbb", KEY = `anon:${PID}`;
// A report as the service sees it, after the HTTP layer resolved the player key.
const report = (id, run, seq, points, name = "測試") => ({ key: `anon:${id}`, name, job: "knight", run, seq, points });
const ask = (id, run, seq, points, name = "測試") => ({ kind: "anon", id, name, job: "knight", run, seq, points });

test("one hunt starts on each hour, including midnight, and no new hunt starts at half past", () => {
  const boss = createWorldBoss();
  const opened = [];
  boss.subscribe((type, data) => { if (type === "open") opened.push(data.startsAt); });
  for (let hour = 0; hour < 24; hour++) {
    const start = NOON + hour * 36e5;
    const next = start + 36e5;
    const window = worldBossWindow(start);
    assert.equal(window.current.startsAt, start);
    assert.equal(window.current.endsAt, start + 18e5);
    assert.equal(window.next.startsAt, next);
    assert.equal(boss.view(null, start).active, true);
    assert.equal(boss.view(null, start + 18e5 - 1).active, true);
    const closed = boss.view(null, start + 18e5);
    assert.equal(closed.active, false);
    assert.equal(closed.event.result, "escaped");
    assert.equal(closed.next, next);
    assert.equal(boss.view(null, next - 1).event.id, window.current.id);
  }
  assert.deepEqual(opened, Array.from({length:24}, (_, i) => NOON + i * 36e5));
});

test("defeating the queen early does not restart her before the next hour", () => {
  let at = NOON;
  const boss = createWorldBoss({ now: () => at, times: "always", minutes: 30, firstPool: 100 });
  const notices = [];
  boss.subscribe(type => notices.push(type));
  at += 2000;
  boss.report(report(PID, "run-hourly", 1, 500));
  assert.equal(boss.view().event.result, "defeated");
  at += 30 * 6e4;
  assert.equal(boss.view().active, false);
  assert.equal(boss.view().next, NOON + 36e5);
  at += 15 * 6e4;
  boss.tick(); boss.tick();
  at += 15 * 6e4;
  assert.equal(boss.view().active, true);
  assert.deepEqual(notices.filter(type => type !== "feed"), ["open", "soon", "open"]);
});

test("custom Taiwan times can still select two daily starts", () => {
  const windowAt = at => worldBossWindow(at, { times: ["12:30","21:00"], minutes: 30 });
  const first = NOON + 18e5;
  assert.equal(windowAt(first - 1).current, null);
  assert.equal(windowAt(first - 1).next.startsAt, first);
  assert.deepEqual(windowAt(first).current, { id: "202612111230", startsAt: first, endsAt: first + 18e5 });
  assert.equal(windowAt(first + 18e5).current, null);
  assert.equal(windowAt(first + 18e5).next.startsAt, NOON + 9 * 36e5);
  assert.equal(windowAt(first + 10 * 36e5).next.startsAt, first + 24 * 36e5);
});

test("upgrading during a legacy half-hour hunt preserves its progress until the next hour", () => {
  const folder = mkdtempSync(join(tmpdir(), "world-boss-hourly-")), file = join(folder, "state.json");
  try {
    let at = NOON + 35 * 6e4;
    const old = createWorldBoss({now: () => at, file, times:["12:30"], minutes:30});
    old.report(report(PID, "run-legacy", 1, 500));
    old.save();
    const boss = createWorldBoss({now: () => at, file});
    assert.equal(boss.view(KEY).me.points, 500);
    assert.equal(boss.view().event.startsAt, NOON + 18e5);
    assert.equal(boss.view().next, NOON + 36e5);
    at = NOON + 36e5;
    assert.equal(boss.view().event.startsAt, at);
    assert.equal(boss.view(KEY).me.points, 0);
  } finally { rmSync(folder, { recursive: true, force: true }); }
});

test("a fresh world boss starts at 90,000 points unless explicitly configured", () => {
  const now = () => NOON;
  const { max, left } = createWorldBoss({ now }).view().event;
  assert.deepEqual([max, left], [90000, 90000]);
  assert.equal(createWorldBoss({ now, firstPool: 75000 }).view().event.max, 75000);
});

test("victories before 4:30 add 25%, 4:30 through 5:00 preserve HP, and later victories take 20% off", () => {
  const defeated = (minutes, pool = 100000) => nextWorldBossPool(pool, { result: "defeated", minutes, share: 0 });
  assert.equal(defeated(4), 125000);
  assert.equal(defeated(269999 / 60000), 125000);
  assert.equal(defeated(270000 / 60000), 100000);
  assert.equal(defeated(270001 / 60000), 100000);
  assert.equal(defeated(4.75, 100037), 100037);
  assert.equal(defeated(299999 / 60000), 100000);
  assert.equal(defeated(300000 / 60000), 100000);
  assert.equal(defeated(300001 / 60000), 80000);
  assert.equal(defeated(351175 / 60000, 715600), 572500);
  assert.equal(defeated(6), 80000);
  assert.equal(defeated(7), 80000);
  assert.equal(defeated(8), 80000);
  assert.equal(defeated(20), 80000);
  assert.equal(defeated(20, 55000), WORLD_BOSS_MIN_POOL);
  // Rounding down to 581,900 would exceed the 20% maximum cut.
  assert.equal(defeated(10, 727400), 582000);
});

test("the target time and both HP steps can be changed", () => {
  const next = (minutes, options) => nextWorldBossPool(100000, { result: "defeated", minutes, share: 0, goal: 10, grow: .5, shrink: .1, ...options });
  assert.deepEqual([8.99, 9, 10, 10.01].map(minutes => next(minutes)), [150000, 100000, 100000, 90000]);
  assert.deepEqual([next(1, { grow: 0 }), next(20, { shrink: 0 })], [100000, 100000]);
  assert.equal(next(30, { result: "escaped", share: .05 }), 95000);
  assert.equal(next(30, { result: "escaped", share: .8 }), 90000);
});

test("phases, points and reports follow the design", () => {
  assert.deepEqual([1, .67, .66, .34, .33, 0].map(worldBossPhase), [1, 1, 2, 2, 3, 3]);
  assert.equal(worldBossPoints(500, 1000), 500);
  assert.equal(worldBossPoints(-5, 1000), 0);
  assert.equal(nextWorldBossPool(100000, { result: "escaped", minutes: 30, share: .1 }), 90000);
  assert.equal(nextWorldBossPool(100000, { result: "escaped", minutes: 30, share: .6 }), 80000);
  // Nobody came: the pool stays. It never drops below the floor (50 times the old 1000).
  assert.equal(nextWorldBossPool(100000, { result: "escaped", minutes: 30, share: 1, players: 0 }), 100000);
  assert.equal(nextWorldBossPool(55000, { result: "escaped", minutes: 30, share: .9 }), WORLD_BOSS_MIN_POOL);
  assert.equal(WORLD_BOSS_MIN_POOL, 1000 * WORLD_BOSS_POOL_SCALE);
  assert.equal(validWorldBossRequest({ kind: "anon", id: "short" }), null);
  assert.equal(validWorldBossRequest({ kind: "guest", id: PID }), null);
  assert.equal(validWorldBossRequest(ask(PID, "run-0001", 0, 5)), null);
  assert.equal(validWorldBossRequest(ask(PID, "run-0001", 1, -1)), null);
  assert.equal(validWorldBossRequest({ ...ask(PID, "run-0001", 1, 5), name: "<>" }), null);
  assert.deepEqual(validWorldBossRequest({ kind: "anon", id: PID, name: "A<b>c", job: "knight" }), { kind: "anon", id: PID, name: "Abc", job: "knight" });
});

test("the rate rises linearly with event time and stops rising at 300 real seconds", () => {
  assert.deepEqual([-1, 0, 75, 150, 225, 300, 600].map(secs => worldBossPointsPerSecond(secs)),
    [220, 220, 240, 260, 280, 300, 300]);
  assert.equal(worldBossPointLimit(-2000, 0), 0);
  assert.equal(worldBossPointLimit(149000, 151000), 520);
  assert.equal(worldBossPointLimit(300000, 302000), 600);
  assert.ok(Math.abs(worldBossPointLimit(299000, 301000) - (600 - 2 / 15)) < 1e-9);
  assert.equal(worldBossPointLimit(0, 300000), 78000);
  const rate = { first: 100, max: 500, ramp: 120 };
  assert.deepEqual([0, 60, 120, 900].map(secs => worldBossPointsPerSecond(secs, rate)), [100, 300, 500, 500]);
  assert.equal(worldBossPointLimit(0, 180000, rate), 36000 + 30000);
});

test("full two-second batches agree with the integrated cap on the leaderboard and result screen", async () => {
  let at = NOON;
  const boss = createWorldBoss({ now: () => at, firstPool: 200000 });
  const run = createWorldBossRun({ endpoint: "local", pid: PID, name: "甲", view: boss.view(KEY),
    fetchImpl: async (_, { body }) => {
      const request = validWorldBossRequest(JSON.parse(body));
      const report = boss.report({ ...request, key: KEY });
      return Response.json({ ...boss.view(KEY), report });
    } });
  const expected = new Map([[60, 13680], [150, 36000], [300, 78000], [450, 123000]]);
  for (let secs = 2; secs <= 450; secs += 2) {
    at = NOON + secs * 1000;
    run.add(1200);
    await run.flush();
    if (!expected.has(secs)) continue;
    const total = expected.get(secs);
    assert.deepEqual(run.state.me, { points: total, pooled: total, rank: 1 });
    assert.equal(run.state.event.top[0].points, total);
    assert.equal(run.state.event.left, 200000 - total);
    assert.equal(run.outstanding, 0);
    assert.ok(worldBossResultHtml(run, (es, en, zh) => zh).includes("實際計入 " + total.toLocaleString("en-US")));
  }
});

test("only new report intervals count, with no initial reserve or idle credit", () => {
  let at = NOON;
  const boss = createWorldBoss({ now: () => at, firstPool: 50000 });
  const send = (seq, points) => boss.report(report(PID, "run-0001", seq, points));
  assert.equal(send(1, 1000).accepted, 0);
  at += 1000;
  assert.equal(send(2, 10).accepted, 10);
  at += 500;
  assert.equal(send(2, 10).reason, "duplicate");
  at += 500;
  // Only the interval from 1s to 2s, even though the first second was mostly unused.
  assert.deepEqual(send(3, 1e6), { accepted: 220.4, pooled: 220.4, reason: "capped" });
  assert.equal(send(4, 1e6).accepted, 0);
  at = NOON + 151000;
  assert.equal(send(5, 1e6).accepted, 520);
  assert.equal(boss.report(report(OTHER, "run-late", 1, 1e6, "第二")).accepted, 520);
  const view = boss.view(KEY);
  assert.equal(view.event.left, Math.round(50000 - 10 - 220.4 - 520 * 2));
  assert.deepEqual(view.me, { points: 750, pooled: 750, rank: 1 });
  assert.deepEqual(view.event.top.map(row => row.name), ["測試", "第二"]);
  assert.equal(view.event.phase, worldBossPhase(view.event.share));
});

test("the first report uses only elapsed event time and the next event resets the ramp", () => {
  const boss = createWorldBoss();
  const hit = report(PID, "run-0001", 1, 2000);
  assert.ok(Math.abs(boss.report(hit, NOON + 1000).accepted - (220 + 2 / 15)) < 1e-9);
  assert.equal(boss.report({...hit, seq: 2}, NOON + 302000).accepted, 600);
  assert.ok(Math.abs(boss.report(hit, NOON + 36e5 + 2000).accepted - (440 + 8 / 15)) < 1e-9);
});

test("damage and burrow bonus share the same cap and a normal opening batch can count 200 points", () => {
  const boss = createWorldBoss({now: () => NOON + 2000});
  assert.equal(boss.report({...report(PID, "run-0001", 1, 200), burrows: 1}).accepted, 200);
  const full = boss.report({...report(OTHER, "run-0002", 1, 1200), burrows: 1});
  assert.ok(Math.abs(full.accepted - (440 + 8 / 15)) < 1e-9);
  assert.equal(full.reason, "capped");
  assert.equal(boss.view().event.feed.filter(entry => entry.type === "burrow").length, 2);
});

test("extra tabs share the last report time and a replaced run cannot consume the new run's interval", () => {
  let at = NOON + 302000;
  const boss = createWorldBoss({ now: () => at, firstPool: 50000 });
  assert.equal(boss.report(report(PID, "tab-one-01", 1, 400)).accepted, 400);
  assert.deepEqual(boss.report(report(PID, "tab-two-02", 1, 1e6)), { accepted: 0, pooled: 0, reason: "capped" });
  at += 500;
  assert.deepEqual(boss.report(report(PID, "tab-one-01", 2, 100)), { accepted: 0, pooled: 0, reason: "replaced" });
  at += 500;
  assert.equal(boss.report(report(PID, "tab-two-02", 2, 1000)).accepted, 300);
  assert.equal(boss.view(KEY).me.points, 700);
});

test("players with different earlier contributions get the same cap beyond 10% and on the last hit", () => {
  let at = NOON + 149000;
  const boss = createWorldBoss({ now: () => at, firstPool: 1550, random: () => 0 });
  assert.equal(boss.report(report(PID, "run-0001", 1, 500, "甲")).pooled, 500);
  assert.equal(boss.report(report(OTHER, "run-0002", 1, 50, "乙")).pooled, 50);
  at += 2000;
  for (const [id, run, name] of [[PID, "run-0001", "甲"], [OTHER, "run-0002", "乙"]]) {
    const hit = boss.report(report(id, run, 2, 1200, name));
    assert.equal(hit.accepted, 520);
    assert.equal(hit.reason, "capped");
  }
  assert.equal(boss.view().event.lastHit.name, "乙");
  assert.deepEqual(boss.view(KEY).me, { points: 1020, pooled: 1020, rank: 1 });
});

test("a steady 220 points/sec is never clipped and a pause cannot bank a larger burst", () => {
  let at = NOON;
  const boss = createWorldBoss({ now: () => at });
  for (let seq = 1; seq <= 69; seq++) {
    at += 2000;
    assert.equal(boss.report(report(PID, "run-0001", seq, 440)).reason, "ok");
  }
  assert.equal(boss.view(KEY).me.points, 30360);
  at += 10000;
  assert.equal(boss.report(report(PID, "run-0001", 70, 2000)).accepted, 518.4);
});

const contributionRows = lines => lines.filter(line => line.startsWith("{")).map(line => JSON.parse(line))
  .filter(row => row.type === "world_boss_contribution");

test("contribution logs separate exact caps, clipping and overkill and survive a restart and run change", t => {
  const dir = mkdtempSync(join(tmpdir(), "wb-contributions-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = join(dir, "world-boss.json"), logs = [];
  let at = NOON + 302000;
  const options = { file, firstPool: 1400, now: () => at, log: line => logs.push(line) };
  let boss = createWorldBoss(options);
  const first = { ...report(PID, "run-first", 1, 1200), rawDamage: 900000, burrows: 1 };
  const eventId = boss.view().event.id;
  assert.equal(boss.report(first).accepted, 600);
  boss.save();
  boss = createWorldBoss(options);
  assert.equal(boss.report(first).reason, "duplicate");
  assert.equal(boss.report(report(PID, "run-second", 1, 0)).accepted, 0);
  at += 2000;
  assert.equal(boss.report({ ...first, seq: 2 }).reason, "replaced");
  assert.equal(boss.report({ ...report(PID, "run-second", 2, 600), rawDamage: 540000 }).reason, "ok");
  assert.deepEqual(contributionRows(logs), []);
  at += 2000;
  const winning = { ...report(PID, "run-second", 3, 300), rawDamage: 270000 };
  assert.equal(boss.report(winning).pooled, 200);
  assert.equal(boss.report(winning).reason, "duplicate");
  assert.equal(boss.report({ ...winning, seq: 4 }).reason, "closed");
  const rows = contributionRows(logs);
  assert.equal(rows.length, 1);
  const [row] = rows;
  assert.match(row.playerRef, /^[a-f0-9]{16}$/);
  assert.deepEqual(row, {
    type: "world_boss_contribution", mode: "dungeon", eventId, startsAt: NOON, endedAt: at, result: "defeated",
    name: "測試", job: "knight", rank: 1, playerRef: row.playerRef, partial: false,
    rawDamage: 1710000, rawPoints: 2100, acceptedPoints: 1500, pooledPoints: 1400,
    clippedPoints: 600, clippedPercent: 28.5714, reports: 3, capHits: 2, clippedReports: 1, capHitPercent: 66.6667,
  });
  assert.doesNotMatch(JSON.stringify(rows), /anon:|player-aaaaaaaaaaaa|run-first|run-second/);
  assert.doesNotMatch(JSON.stringify(boss.view(KEY)), /rawDamage|rawPoints|clipped|contribution|playerRef|capHits/);
  boss = createWorldBoss(options);
  assert.equal(boss.report(winning).reason, "duplicate");
  at = NOON + 36e5;
  boss.tick();
  assert.equal(contributionRows(logs).length, 1);
  const archive = readFileSync(`${file}.contributions/${NOON}.jsonl`, "utf8").trim().split("\n");
  assert.deepEqual(archive.map(line => JSON.parse(line)), rows);
});

test("contributions on expiry include fully clipped players, keep names distinct, and merge linked identities", () => {
  let at = NOON;
  const logs = [], boss = createWorldBoss({ now: () => at, log: line => logs.push(line) });
  assert.equal(boss.report(report(OTHER, "run-zero", 1, 80)).accepted, 0);
  at += 2000;
  boss.report({ ...report(PID, "run-anon", 1, 100), rawDamage: 240000 });
  const account = { ...report(PID, "run-linked", 1, 200), key: "account:42", rawDamage: 0 };
  boss.report(account);
  boss.link(KEY, "account:42");
  at += 2000;
  boss.report({ ...account, seq: 2, points: 1000, rawDamage: 2400000 });
  at = NOON + 18e5;
  boss.tick(); boss.tick();
  const rows = contributionRows(logs);
  assert.equal(rows.length, 2);
  const linked = rows.find(r => r.rank === 1), unranked = rows.find(r => r.rank === null);
  assert.equal(linked.name, unranked.name);
  assert.notEqual(linked.playerRef, unranked.playerRef);
  assert.equal(linked.result, "escaped");
  assert.equal(linked.rawDamage, 2640000);
  assert.equal(linked.rawPoints, 1300);
  assert.equal(linked.acceptedPoints, 741.6);
  assert.equal(linked.clippedPoints, 558.4);
  assert.deepEqual([linked.reports, linked.capHits, linked.clippedReports], [3, 1, 1]);
  assert.equal(unranked.rawDamage, null);
  assert.deepEqual([unranked.acceptedPoints, unranked.clippedPoints, unranked.clippedPercent], [0, 80, 100]);
  assert.equal(unranked.capHits, 1);
});

test("optional HP telemetry cannot change credit and older clients never imply zero damage", () => {
  const req = ask(PID, "run-test", 1, 100);
  for (const rawDamage of [undefined, null, -1, "100", Infinity, NaN, 1e30]) {
    assert.deepEqual(validWorldBossRequest({ ...req, rawDamage }), validWorldBossRequest(req));
  }
  assert.equal(validWorldBossRequest({ ...req, rawDamage: 0 }).rawDamage, 0);
  const logs = [], boss = createWorldBoss({ now: () => NOON + 2000, firstPool: 200, log: line => logs.push(line) });
  boss.report({ ...validWorldBossRequest({ ...req, rawDamage: 1234.5 }), key: KEY });
  boss.report({ ...validWorldBossRequest({ ...req, seq: 2 }), key: KEY }, NOON + 4000);
  const [row] = contributionRows(logs);
  assert.equal(row.rawDamage, null);
  assert.equal(row.acceptedPoints, 200);
  assert.equal(row.rawPoints, 200);
  assert.equal(row.clippedPercent, 0);
  assert.equal(row.capHits, 0);
});

test("a pre-upgrade snapshot cannot turn unobserved damage into a false clipping ratio", t => {
  const dir = mkdtempSync(join(tmpdir(), "wb-old-stats-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = join(dir, "world-boss.json"), logs = [];
  let at = NOON + 302000;
  const options = { file, firstPool: 1000, now: () => at, log: line => logs.push(line) };
  const first = createWorldBoss(options);
  first.report(report(PID, "run-first", 1, 500));
  first.save();
  const saved = JSON.parse(readFileSync(file, "utf8"));
  delete saved.event.players[0].contribution;
  writeFileSync(file, JSON.stringify(saved));
  at += 2000;
  const resumed = createWorldBoss(options);
  resumed.report(report(PID, "run-first", 2, 1200));
  assert.equal(resumed.view(KEY).me.points, 1100);
  const [row] = contributionRows(logs);
  assert.equal(row.partial, true);
  assert.deepEqual([row.rawPoints, row.acceptedPoints, row.clippedPoints, row.clippedPercent], [1200, 600, 600, 50]);
});

test("an unwritable contribution path cannot block settlement or saving the winning receipt", t => {
  const dir = mkdtempSync(join(tmpdir(), "wb-log-errors-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = join(dir, "world-boss.json"), logs = [];
  writeFileSync(file + ".contributions", "not a directory");
  const opts = { file, firstPool: 10, now: () => NOON + 2000, log: line => logs.push(line) };
  const hit = report(PID, "run-receipt", 1, 20);
  const reward = createWorldBoss(opts).report(hit).lastHitReward;
  assert.ok(reward);
  assert.ok(logs.some(line => line.includes("contribution log failed")));
  assert.equal(contributionRows(logs).length, 1);
  assert.equal(createWorldBoss(opts).report(hit).lastHitReward, reward);
});

test("a solo hunter can clear the default pool across three five-minute runs", () => {
  let at = NOON;
  const boss = createWorldBoss({ now: () => at });
  // 100 points per real second, reported every two seconds. Allow ten seconds to re-enter.
  for (let run = 1; run <= 3; run++) {
    for (let seq = 1; seq <= 150; seq++) {
      at += 2000;
      boss.report(report(PID, `solo-run-${run}`, seq, 200));
    }
    assert.equal(boss.view().event.left, 90000 - run * 30000);
    at += 10000;
  }
  assert.equal(boss.view().event.result, "defeated");
  assert.equal(boss.view().event.players, 1);
  assert.equal(boss.pool, 72000);
});

test("a kill at 4:30 from event opening carries exact HP into the next hunt even with a late arrival", () => {
  let at = NOON + 20000;
  const boss = createWorldBoss({ now: () => at, firstPool: 50123 });
  for (let seq = 1; seq <= 126; seq++) {
    boss.report(report(PID, "run-stable", seq, 400));
    at += 2000;
  }
  assert.equal(boss.view().event.result, "defeated");
  assert.equal(boss.view().event.endedAt, NOON + 270000);
  at = NOON + 36e5;
  assert.equal(boss.view().event.max, 50123);
});

test("the next hour uses real time since opening even with late arrivals and a custom hunt window", () => {
  let at = NOON + 4 * 6e4;
  const boss = createWorldBoss({ now: () => at, firstPool: 96000, minutes: 60 });
  // Four hunters join after four minutes and take four more to finish.
  for (let seq = 1; seq <= 120; seq++) {
    at += 2000;
    for (let i = 0; i < 4; i++) boss.report(report(PID + i, "late-hunt", seq, 200));
  }
  assert.equal(boss.view().event.result, "defeated");
  assert.equal(boss.view().event.max, 96000);
  assert.equal(boss.pool, 76800);
  at = NOON + 36e5;
  assert.equal(boss.view().event.max, 76800);
});

test("a high contributor can land the last hit and only remaining HP is deducted", () => {
  let at = NOON + 302000;
  const boss = createWorldBoss({ now: () => at, firstPool: 1300, random: () => 0 });
  boss.report(report(PID, "run-high", 1, 600, "甲"));
  boss.report(report(OTHER, "run-other", 1, 550, "乙"));
  at += 1000;
  const hit = report(PID, "run-high", 2, 200, "甲");
  assert.deepEqual(boss.report(hit), { accepted: 200, pooled: 150, reason: "ok", lastHitReward: 4146 });
  assert.equal(boss.report(hit).reason, "duplicate");
  assert.equal(boss.report(report(OTHER, "run-other", 2, 200, "乙")).reason, "closed");
  const { event, me } = boss.view(KEY);
  assert.equal(event.left, 0);
  assert.equal(event.lastHit.name, "甲");
  assert.deepEqual(me, { points: 800, pooled: 750, rank: 1 });
});

test("emptying the pool defeats the queen for everyone and records the last hit", () => {
  let at = NOON + 6e4;
  const logs = [];
  const boss = createWorldBoss({ now: () => at, firstPool: 1000, random: () => .09, log: line => logs.push(line) });
  boss.report(report(PID, "run-0001", 1, 100));
  for (let i = 0; i < 20 && !boss.view().event.result; i++) {
    at += 10000;
    boss.report(report(`player-${String(i).padStart(14, "0")}`, `run-last-${i}`, 1, 100, "最後"));
  }
  const view = boss.view();
  assert.equal(view.active, false);
  assert.equal(view.event.result, "defeated");
  assert.deepEqual(view.event.lastHit, { name: "最後", job: "knight", reward: 4146 });
  assert.equal(boss.report(report(PID, "run-0001", 2, 10)).reason, "closed");
  // Beaten quickly: the next queen is tougher, and never below the floor.
  assert.equal(boss.pool, WORLD_BOSS_MIN_POOL);
  assert.ok(logs.some(line => line.includes("defeated")));
});

test("an event that runs out of time ends with the queen escaping, and the next one opens fresh", () => {
  let at = NOON + 12e4;
  const boss = createWorldBoss({ now: () => at, firstPool: 100000 });
  boss.report(report(PID, "run-0001", 1, 500));
  at = NOON + 18e5 + 1000;
  const view = boss.view(KEY);
  assert.equal(view.active, false);
  assert.equal(view.event.result, "escaped");
  assert.deepEqual(view.me, { points: 500, pooled: 500, rank: 1 });
  assert.equal(boss.pool, 80000);
  at = NOON + 36e5 + 1000;
  const next = boss.view(KEY);
  assert.equal(next.active, true);
  assert.equal(next.event.max, 80000);
  assert.deepEqual(next.me, { points: 0, pooled: 0, rank: null });
});

test("an anonymous player linked to an account keeps their points, and the old id counts for the account", () => {
  let at = NOON + 6e4;
  const boss = createWorldBoss({ now: () => at, firstPool: 50000 });
  boss.report({ ...report(PID, "run-0009", 1, 200), key: "account:42" });
  at += 2000;
  boss.report(report(PID, "run-0001", 1, 300));
  assert.equal(boss.link(KEY, "account:42"), true);
  assert.deepEqual(boss.view("account:42").me, { points: 500, pooled: 500, rank: 1 });
  assert.equal(boss.view().event.players, 1);
  assert.equal(boss.report({ ...report(PID, "run-0009", 2, 200), key: "account:42" }).accepted, 0);
  at += 5000;
  assert.equal(boss.report(report(PID, "run-0010", 1, 100)).accepted, 100);
  assert.equal(boss.view(KEY).me.points, 600);
  assert.equal(boss.link("account:42", "account:42"), false);
});

test("the snapshot restores the event, pool, players and links after a restart", () => {
  const folder = mkdtempSync(join(tmpdir(), "world-boss-")), file = join(folder, "state.json");
  try {
    let at = NOON + 6e4;
    const first = createWorldBoss({ now: () => at, firstPool: 50000, file });
    first.report(report(PID, "run-0001", 1, 400));
    first.link("anon:someone-else-00000", "account:7");
    first.save();
    const saved = JSON.parse(readFileSync(file, "utf8"));
    assert.equal(saved.v, 3);
    assert.equal(saved.event.left, 49600);
    at += 5000;
    const second = createWorldBoss({ now: () => at, firstPool: 50000, file });
    assert.equal(second.view(KEY).event.left, 49600);
    assert.deepEqual(second.view(KEY).me, { points: 400, pooled: 400, rank: 1 });
    // The same report number from before the restart still counts once.
    assert.equal(second.report(report(PID, "run-0001", 1, 400)).accepted, 0);
    second.report({ ...report("someone-else-00000", "run-0002", 1, 50) });
    assert.equal(second.view("account:7").me.points, 50);
  } finally { rmSync(folder, { recursive: true, force: true }); }
});

test("an old snapshot retains the last report time but never restores saved credit", () => {
  const folder = mkdtempSync(join(tmpdir(), "world-boss-rate-")), file = join(folder, "state.json");
  try {
    let at = NOON + 302000;
    const opts = { now: () => at, file };
    const boss = createWorldBoss(opts);
    boss.report(report(PID, "run-0001", 1, 100));
    boss.save();
    const old = JSON.parse(readFileSync(file, "utf8"));
    const player = old.event.players[0];
    delete player.lastReportAt;
    Object.assign(player, { tokens: 900, refilledAt: at });
    writeFileSync(file, JSON.stringify(old));
    at += 500;
    const resumed = createWorldBoss(opts);
    assert.equal(resumed.report(report(PID, "run-0001", 2, 1000)).accepted, 150);
    resumed.save();
    const saved = JSON.parse(readFileSync(file, "utf8")).event.players[0];
    assert.equal(saved.lastReportAt, at);
    assert.ok(!("tokens" in saved) && !("refilledAt" in saved));
    const again = createWorldBoss(opts);
    assert.equal(again.report(report(PID, "run-0001", 3, 1000)).accepted, 0);
    assert.equal(again.view(KEY).me.points, 250);
  } finally { rmSync(folder, { recursive: true, force: true }); }
});

test("a pool saved on the old scale is multiplied once when the service loads it", () => {
  const folder = mkdtempSync(join(tmpdir(), "world-boss-scale-")), file = join(folder, "state.json");
  try {
    writeFileSync(file, JSON.stringify({ v: 2, pool: 1250, aliases: [], event: null }));
    const at = NOON + 6e4, first = createWorldBoss({ now: () => at, file });
    assert.equal(first.pool, 1250 * WORLD_BOSS_POOL_SCALE);
    assert.equal(first.view().event.max, 62500);
    first.save();
    assert.equal(JSON.parse(readFileSync(file, "utf8")).v, 3);
    // Loaded again: no second multiplication.
    assert.equal(createWorldBoss({ now: () => at, file }).view().event.max, 62500);
  } finally { rmSync(folder, { recursive: true, force: true }); }
});

test("shutdown drains an in-flight world boss report before saving its final snapshot", async () => {
  const folder=mkdtempSync(join(tmpdir(),"world-boss-drain-")),file=join(folder,"world-boss.json");
  const options={now:()=>NOON+60000,firstPool:3000,file};
  let entered,release,closing;
  const pending=new Promise(r=>entered=r),gate=new Promise(r=>release=r);
  const app=createPartyServer({worldBoss:createWorldBoss(options),worldBossIdentity:async()=>{entered();await gate;return KEY;}}),base=await app.listen();
  try {
    const response=fetch(`${base}/world-boss`,{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify(ask(PID,"shutdown-run-0001",1,123)),signal:AbortSignal.timeout(5000)}).then(r=>r.json());
    await pending;closing=app.close();release();await response;await closing;
    assert.equal(createWorldBoss(options).view(KEY).me.points,123);
  } finally {release();await (closing??app.close());rmSync(folder,{recursive:true,force:true});}
});

test("the battle service answers world boss status and reports over HTTP", async () => {
  let at = NOON + 6e4;
  const app = createPartyServer({ worldBoss: createWorldBoss({ now: () => at, firstPool: 3000 }), now: () => at });
  const base = await app.listen();
  try {
    const health = await (await fetch(`${base}/health`)).json();
    assert.equal(health.worldBoss, true);
    const publicView = await (await fetch(`${base}/world-boss`)).json();
    assert.equal(publicView.event.left, 3000);
    assert.equal(publicView.me, null);
    const post = body => fetch(`${base}/world-boss`, { method: "POST", headers: { "content-type": "application/json", origin: "http://127.0.0.1:8765" }, body: JSON.stringify(body) });
    const answer = await post(ask(PID, "run-0001", 1, 250));
    assert.equal(answer.status, 200);
    assert.equal(answer.headers.get("access-control-allow-origin"), "http://127.0.0.1:8765");
    const view = await answer.json();
    assert.deepEqual(view.report, { accepted: 250, pooled: 250, reason: "ok" });
    assert.deepEqual(view.me, { points: 250, pooled: 250, rank: 1 });
    assert.equal((await post({ kind: "anon", id: "bad" })).status, 400);
    // Account ids are a valid format but need a login this service does not have yet.
    assert.equal((await post({ kind: "account", id: PID, name: "測試" })).status, 401);
    const blocked = await fetch(`${base}/world-boss`, { method: "POST", headers: { origin: "https://evil.example" }, body: "{}" });
    assert.equal(blocked.status, 403);
  } finally { await app.close(); }
  // Without a world boss the route is missing, and health says so.
  const plain = createPartyServer();
  const plainBase = await plain.listen();
  try {
    assert.equal((await fetch(`${plainBase}/world-boss`)).status, 404);
    assert.equal((await (await fetch(`${plainBase}/health`)).json()).worldBoss, false);
  } finally { await plain.close(); }
});

test("a browser run batches points and resends an unanswered report with the same number", async () => {
  let at = NOON + 6e4, fail = true;
  const boss = createWorldBoss({ now: () => at, firstPool: 5000 });
  const sent = [];
  const fetchImpl = async (url, { body }) => {
    const value = JSON.parse(body);
    sent.push(value);
    if (fail) throw new Error("offline");
    const asked = validWorldBossRequest(value), key = `${asked.kind}:${asked.id}`;
    const run = asked.run ? boss.report({ ...asked, key }) : null;
    return { ok: true, status: 200, json: async () => ({ ...boss.view(key), ...run ? { report: run } : {} }) };
  };
  const random = { getRandomValues: array => array.fill(7) };
  const run = createWorldBossRun({ endpoint: "http://127.0.0.1/world-boss", pid: PID, name: "測試", job: "knight", view: boss.view(KEY), fetchImpl, random });
  assert.equal(run.open(), true);
  run.add(100, 240000); run.add(50, 120000);
  await run.flush();
  assert.equal(run.failures, 1);
  fail = false;
  run.add(25, 60000);
  await run.flush();
  // The failed batch went again as report 1; the later points wait for report 2.
  assert.deepEqual(sent.map(body => [body.seq, body.points, body.rawDamage]), [[1, 150, 360000], [1, 150, 360000]]);
  at += 2000;
  await run.flush();
  assert.deepEqual(sent.at(-1).seq, 2);
  assert.equal(sent.at(-1).rawDamage, 60000);
  assert.equal(run.state.me.points, 175);
  assert.equal(run.earned, 175);
  assert.equal(run.share(), (5000 - 175) / 5000);
  // Another tab of the same player takes over; this run learns it no longer counts.
  boss.report(report(PID, "other-tab-01", 1, 10));
  run.add(5); await run.flush();
  assert.equal(run.replaced, true);
  // A practice entry disarms; a world entry is claimed by the next battle only once.
  armWorldBossRun(run); disarmWorldBossRun();
  assert.equal(claimWorldBossRun({}), null);
  armWorldBossRun(run);
  const game = {};
  assert.equal(claimWorldBossRun(game), run);
  assert.equal(run.game, game);
  assert.equal(claimWorldBossRun({}), null);
});

test("the player id is kept per browser profile and the panel escapes names", () => {
  const store = new Map(), storage = { getItem: key => store.get(key) ?? null, setItem: (key, value) => store.set(key, value) };
  const random = { getRandomValues: array => array.fill(9) };
  const pid = worldBossPlayerId(storage, random);
  assert.match(pid, /^[A-Za-z0-9_-]{16,40}$/);
  assert.equal(worldBossPlayerId(storage, { getRandomValues: () => { throw Error("not again"); } }), pid);
  const text = (es, en, zh) => zh, escape = value => value.replace(/</g, "&lt;");
  const boss = createWorldBoss({ now: () => NOON + 6e4, firstPool: 5000 });
  boss.report(report(PID, "run-0001", 1, 100, "<b>"));
  const html = worldBossPanelHtml(boss.view(KEY), { text, escape, now: NOON + 6e4 });
  assert.match(html, /蟻后出現中/);
  assert.match(html, /&lt;b>/);
  assert.doesNotMatch(html, /<b><b>/);
  assert.match(worldBossPanelHtml(null, { text, escape }), /無法連線/);
});

test("a world run lasts fifteen game minutes from the queen's arrival, and reports may say how often she burrowed", () => {
  assert.equal(WORLD_BOSS_RUN_SECS, 900);
  assert.equal(WORLD_BOSS_RUN_SECS / WORLD_BOSS_PACE, 450);
  assert.equal(WORLD_BOSS_PACE, 2);
  assert.equal(validWorldBossRequest(ask(PID, "run-0001", 1, 5)).burrows, 0);
  assert.equal(validWorldBossRequest({ ...ask(PID, "run-0001", 1, 1400), burrows: 1 }).burrows, 1);
  assert.equal(validWorldBossRequest({ ...ask(PID, "run-0001", 1, 1400), burrows: 4 }), null);
  assert.equal(validWorldBossRequest({ ...ask(PID, "run-0001", 1, 1400), burrows: 1.5 }), null);
});

test("the event feed tells everyone who joined, who made her burrow, the phases, the last stretch and the last hit", () => {
  let at = NOON + 302000;
  const boss = createWorldBoss({ now: () => at, firstPool: 3000 });
  boss.report(report(PID, "run-0001", 1, 100, "甲"));
  // A burrow needs at least the burrow bonus in accepted points.
  boss.report({ ...report(OTHER, "run-0002", 1, 50, "乙"), burrows: 2 });
  at += 10000;
  boss.report({ ...report(OTHER, "run-0002", 2, 800, "乙"), burrows: 1 });
  const types = view => view.event.feed.map(entry => entry.type);
  // Still in phase one until the next report.
  assert.equal(boss.view().event.left, 2250);
  assert.deepEqual(types(boss.view()), ["join", "join", "burrow"]);
  const burrow = boss.view(KEY).event.feed.at(-1);
  assert.deepEqual({ name: burrow.name, count: burrow.count, mine: burrow.mine }, { name: "乙", count: 1, mine: false });
  assert.equal(boss.view(`anon:${OTHER}`).event.feed.at(-1).mine, true);
  // Keys never leave the service; the public view has no "mine" at all.
  assert.ok(boss.view().event.feed.every(entry => !("key" in entry) && !("mine" in entry)));
  for (let i = 0; !boss.view().event.result && i < 40; i++) {
    at += 10000;
    boss.report(report(`player-${String(i).padStart(14, "0")}`, `run-many-${i}`, 1, 300, `玩家${i}`));
  }
  const feed = boss.view().event.feed;
  assert.equal(feed.filter(entry => entry.type === "phase").map(entry => entry.phase).join(), "2,3");
  assert.equal(feed.filter(entry => entry.type === "low").length, 1);
  assert.equal(feed.at(-1).type, "defeated");
  assert.equal(feed.at(-1).name, boss.view().event.lastHit.name);
  assert.ok(feed.length <= WORLD_BOSS_FEED_SHOWN);
  assert.ok(feed.every((entry, index) => index === 0 || entry.id > feed[index - 1].id));
});

test("an event that runs out says so in the feed, the feed stays short and survives a restart", () => {
  const folder = mkdtempSync(join(tmpdir(), "world-boss-feed-")), file = join(folder, "state.json");
  try {
    let at = NOON + 6e4;
    const boss = createWorldBoss({ now: () => at, firstPool: 1e6, file });
    for (let i = 0; i < WORLD_BOSS_FEED_KEEP + 10; i++) boss.report(report(`player-${String(i).padStart(14, "0")}`, `run-feed-${i}`, 1, 1, `玩家${i}`));
    boss.save();
    assert.equal(JSON.parse(readFileSync(file, "utf8")).event.feed.length, WORLD_BOSS_FEED_KEEP);
    at += 1000;
    const again = createWorldBoss({ now: () => at, firstPool: 1e6, file });
    assert.equal(again.view().event.feed.at(-1).name, `玩家${WORLD_BOSS_FEED_KEEP + 9}`);
    at = NOON + 18e5 + 1000;
    assert.equal(again.view().event.feed.at(-1).type, "escaped");
  } finally { rmSync(folder, { recursive: true, force: true }); }
});

test("the battle shows only feed entries that are new and not the player's own", () => {
  const text = (es, en, zh) => zh, read = worldBossFeedReader();
  const state = feed => ({ event: { feed } });
  assert.deepEqual(read(state([{ id: 1, type: "join", name: "舊" }])), []);
  const fresh = read(state([{ id: 1, type: "join", name: "舊" }, { id: 2, type: "burrow", name: "乙", count: 1 },
    { id: 3, type: "burrow", name: "我", mine: true }, { id: 4, type: "phase", phase: 3 }]));
  assert.deepEqual(fresh.map(entry => entry.id), [2, 4]);
  assert.deepEqual(read(state([{ id: 4, type: "phase", phase: 3 }])), []);
  assert.equal(worldBossFeedText(fresh[0], text), "乙 讓蟻后鑽回地底");
  assert.equal(worldBossFeedText({ type: "burrow", name: "乙", count: 2 }, text), "乙 讓蟻后鑽回地底 ×2");
  assert.equal(worldBossFeedText(fresh[1], text), "全服蟻后進入狂怒！");
  assert.equal(worldBossFeedText({ type: "phase", phase: 2 }, text), "全服蟻后進入產卵期！");
  assert.equal(worldBossFeedText({ type: "low" }, text), "全服蟻后只剩 10%！");
  const own = { id: 5, type: "defeated", mine: true, name: "丙", reward: 4146 };
  assert.deepEqual(read(state([own])), [own]);
  assert.equal(worldBossFeedText(own, text), "全服已擊敗蟻后！ 最後一擊: 丙，獲得[蟻后卡片]");
  assert.equal(worldBossFeedText({ type: "someday" }, text), null);
});

test("a run sends its burrows with its points, settles its last report and shows its result", async () => {
  let at = NOON + 302000;
  const boss = createWorldBoss({ now: () => at, firstPool: 50000 });
  boss.report(report(OTHER, "run-0002", 1, 800, "乙"));
  const sent = [];
  let release;
  const fetchImpl = async (url, { body }) => {
    const value = JSON.parse(body);
    sent.push(value);
    if (value.seq === 1) await new Promise(resolve => { release = resolve; });
    if (value.seq === 2) at += 500;
    const asked = validWorldBossRequest(value), key = `${asked.kind}:${asked.id}`;
    const result = asked.run ? boss.report({ ...asked, key }) : null;
    return { ok: true, status: 200, json: async () => ({ ...boss.view(key), ...result ? { report: result } : {} }) };
  };
  const random = { getRandomValues: array => array.fill(3) };
  const run = createWorldBossRun({ endpoint: "http://127.0.0.1/world-boss", pid: PID, name: "測試", job: "knight", view: boss.view(KEY), fetchImpl, random });
  run.add(600); run.add(200); run.burrow();
  const first = run.flush();
  // A report is in flight: flushing again waits for it instead of sending another.
  assert.equal(run.flush(), first);
  run.add(150);
  const settled = run.settle();
  await new Promise(resolve => setImmediate(resolve));
  release();
  await settled;
  assert.deepEqual(sent.map(body => [body.seq, body.points, body.burrows]), [[1, 800, 1], [2, 150, undefined]]);
  assert.equal(run.state.me.points, 750);
  assert.equal(boss.view().event.feed.filter(entry => entry.type === "burrow").length, 1);
  run.ended = "time";
  const text = (es, en, zh) => zh;
  const html = worldBossResultHtml(run, text);
  assert.match(html, /本場時間到/);
  assert.match(html, /本場討伐點<\/span><b>950/);
  assert.match(html, /實際計入 750/);
  assert.match(html, /累積討伐點<\/span><b>750/);
  assert.match(html, /目前名次<\/span><b>#1 \/ 2/);
  run.ended = "escaped";
  assert.match(worldBossResultHtml(run, text), /討伐時間結束/);
});

test("a run belongs to its event: once a newer one opens, it counts as escaped and sends nothing more", async () => {
  let at = NOON + 6e4;
  const boss = createWorldBoss({ now: () => at, times: "always", minutes: 60, firstPool: 50000 });
  const sent = [];
  const fetchImpl = async (url, { body }) => {
    const value = JSON.parse(body);
    sent.push(value);
    const asked = validWorldBossRequest(value), key = `${asked.kind}:${asked.id}`;
    const result = asked.run ? boss.report({ ...asked, key }) : null;
    return { ok: true, status: 200, json: async () => ({ ...boss.view(key), ...result ? { report: result } : {} }) };
  };
  const run = createWorldBossRun({ endpoint: "http://127.0.0.1/world-boss", pid: PID, name: "測試", job: "knight", view: boss.view(KEY), fetchImpl,
    random: { getRandomValues: array => array.fill(5) } });
  assert.equal(run.over(), null);
  at += 36e5;
  await run.flush();
  assert.notEqual(run.state.event.id, run.eventId);
  assert.equal(run.over(), "escaped");
  assert.equal(run.open(), false);
  run.add(300);
  await run.flush();
  assert.ok(sent.every(body => body.run === undefined));
  assert.equal(boss.view(KEY).me.points, 0);
});

test("a party may hunt the world boss: its trip is always world: 1 at the standard difficulty, and practice stays solo", async () => {
  const { validatePartyTrip, PARTY_WORLD_BOSS_STAGE, PARTY_STAGES } = await import("../ro-survivors-frontend-2026-12-02/standalone-party-protocol.js");
  assert.equal(PARTY_WORLD_BOSS_STAGE, "ant_nest");
  // Not an expedition stage: the map picker and quick party never offer it.
  assert.equal(PARTY_STAGES.includes("ant_nest"), false);
  assert.deepEqual(validatePartyTrip({ stage: "ant_nest", diff: { world: 1, bank: 1 } }),
    { stage: "ant_nest", diff: { count: 1, damage: 1, hp: 1, speed: 1, events: 1, pace: 2, world: 1, bank: 1 } });
  // Requests for normal or faster play cannot change the shared hunt speed.
  for (const pace of [1, 2, 3])
    assert.equal(validatePartyTrip({stage:"ant_nest", diff:{world:1, pace}}).diff.pace, 2);
  assert.deepEqual(validatePartyTrip({ stage: "ant_nest", diff: { world: 1, count: 3, hp: 2, pace: 3, easy: 1, bossUp: 1 } }).diff,
    { count: 1, damage: 1, hp: 1, speed: 1, events: 1, pace: 2, world: 1 });
  assert.equal(validatePartyTrip({ stage: "ant_nest", diff: { count: 1, damage: 1, hp: 1, speed: 1, events: 1 } }), null);
  assert.equal(validatePartyTrip({ stage: "ant_nest", diff: { world: 1, bank: 2 } }), null);
  assert.equal(validatePartyTrip({ stage: "ant_nest" }), null);
  // Other stages ignore the flag.
  assert.equal(validatePartyTrip({ stage: "labyrinth", diff: { count: 1, damage: 1, hp: 1, speed: 1, events: 1, world: 1 } }).diff.world, undefined);
});

test("the service announces the coming event fifteen minutes ahead, its opening, and the feed entries the south gate shows", () => {
  let at = NOON - 20 * 6e4;
  const boss = createWorldBoss({ now: () => at, firstPool: 3000 });
  const heard = [];
  const stop = boss.subscribe((type, data) => heard.push(type === "feed" ? data.type : type));
  boss.tick();
  assert.deepEqual(heard, []);
  at = NOON - 15 * 6e4; boss.tick(); boss.tick();
  assert.deepEqual(heard, ["soon"]);
  at = NOON + 2000; boss.tick();
  assert.deepEqual(heard, ["soon", "open"]);
  // Joins and burrows stay in the feed; phases, the last tenth and the end are announced.
  for (let i = 0; i < 12 && !boss.view().event.result; i++)
    boss.report({ key: `anon:player-${String(i).padStart(14, "0")}`, name: `P${i}`, job: "knight", run: `run-ann-${i}`, seq: 1, points: 300, burrows: 1 });
  assert.deepEqual(heard.slice(2), ["phase", "phase", "low", "defeated"]);
  stop();
  boss.tick(NOON + 2 * 36e5);
  assert.equal(heard.length, 6);
});

test("back-to-back events announce the next one only once the current one is over", () => {
  let at = NOON + 46 * 6e4;
  const boss = createWorldBoss({ times: "always", minutes: 60, now: () => at, firstPool: 3000 });
  const heard = [];
  boss.subscribe((type, data) => heard.push(type === "feed" ? data.type : type));
  boss.tick();
  // Still being fought 14 minutes before the next one: no "soon" yet.
  assert.deepEqual(heard, ["open"]);
  for (let i = 0; i < 12 && !boss.view().event.result; i++)
    boss.report({ key: `anon:player-${String(i).padStart(14, "0")}`, name: `P${i}`, job: "knight", run: `run-b2b-${i}`, seq: 1, points: 1000 });
  at += 6e4; boss.tick();
  assert.equal(heard.at(-1), "soon");
});

test("the battle service streams the world boss state and its notices to the south gate", async () => {
  const boss = createWorldBoss({ times: "always", minutes: 60, firstPool: 3000, now: () => NOON + 60000 });
  const app = createPartyServer({ worldBoss: boss });
  const base = await app.listen();
  try {
    const response = await fetch(`${base}/world-boss/stream`, { headers: { origin: "http://127.0.0.1:8765" } });
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("content-type"), "text/event-stream");
    assert.equal(response.headers.get("access-control-allow-origin"), "http://127.0.0.1:8765");
    const reader = response.body.getReader(), decoder = new TextDecoder();
    let text = "", pending = null;
    const until = async (pattern, ms = 3000) => {
      const end = Date.now() + ms;
      while (!pattern.test(text) && Date.now() < end) {
        pending ??= reader.read();
        const result = await Promise.race([pending, new Promise(resolve => setTimeout(() => resolve(null), end - Date.now()))]);
        if (!result) break;
        pending = null;
        if (result.done) break;
        text += decoder.decode(result.value);
      }
      return pattern.test(text);
    };
    assert.ok(await until(/event: state\ndata: \{[^\n]*"active":true/), text);
    // The stream's state is small: no ranking and no feed.
    assert.doesNotMatch(text, /"top"|"feed"/);
    for (let i = 0; i < 6; i++) boss.report({ key: `anon:stream-${String(i).padStart(14, "0")}`, name: `S${i}`, job: "knight", run: `run-str-${i}`, seq: 1, points: 450 });
    assert.equal(boss.view().event.left, 300);
    assert.ok(await until(/"type":"low"/), text);
    assert.match(text, /event: notice\ndata: \{"type":"phase"[^\n]*"phase":2/);
    assert.doesNotMatch(text, /"type":"join"/);
    boss.report(report(PID, "stream-final", 1, 1000));
    assert.ok(await until(/"type":"defeated"[^\n]*"reward":/), text);
    assert.ok(text.includes('"reward":' + boss.view().event.lastHit.reward));
    assert.doesNotMatch(text, /winningReport|stream-final|anon:/);
    await reader.cancel();
    assert.equal((await fetch(`${base}/world-boss/stream`, { method: "POST" })).status, 404);
    assert.equal((await fetch(`${base}/world-boss/stream`, { headers: { origin: "https://evil.example" } })).status, 403);
  } finally { await app.close(); }
  const plain = createPartyServer(), plainBase = await plain.listen();
  try { assert.equal((await fetch(`${plainBase}/world-boss/stream`)).status, 404); } finally { await plain.close(); }
});

test("the south gate ticker and chat lines read the stream", async () => {
  const { worldBossTickerText, worldBossNoticeText } = await import("../ro-survivors-frontend-2026-12-02/standalone-world-boss.js");
  const zh = (es, en, text) => text, at = NOON + 18 * 6e4;
  const open = { now: at, active: true, next: NOON + 36e5, event: { id: "e", endsAt: NOON + 36e5, max: 1000, left: 650, result: null } };
  assert.equal(worldBossTickerText(open, at, zh), "副本王：蟻后出現中！ 65% · 42:00 · 到特殊副本參加");
  assert.match(worldBossTickerText({ ...open, active: false, event: { ...open.event, result: "defeated", left: 0, endedAt: at, lastHit: { name: "甲" } } }, at + 6e4, zh), /全服已擊敗蟻后！ 最後一擊: 甲/);
  // Fifteen minutes after it ended, and outside the last fifteen minutes before the next one, it is quiet.
  assert.equal(worldBossTickerText({ ...open, active: false, event: { ...open.event, result: "escaped", endedAt: at } }, at + 16 * 6e4, zh), null);
  assert.equal(worldBossTickerText({ now: at, active: false, next: at + 16 * 6e4, event: null }, at, zh), null);
  // Both at once: how it ended, then the coming one.
  assert.match(worldBossTickerText({ now: at, active: false, next: at + 20 * 6e4, event: { ...open.event, result: "defeated", left: 0, endedAt: at, lastHit: { name: "甲" } } }, at + 6 * 6e4, zh),
    /^副本王 · 全服已擊敗蟻后！ 最後一擊: 甲 · 副本王：蟻后將於 .+ 出現 · 剩 14:00$/);
  assert.match(worldBossTickerText({ now: at, active: false, next: at + 9 * 6e4, event: null }, at, zh), /^副本王：蟻后將於 .+ 出現 · 剩 9:00$/);
  assert.match(worldBossNoticeText({ type: "soon", startsAt: NOON }, zh), /^副本王：蟻后將於 .+ 出現，到特殊副本參加討伐！$/);
  assert.equal(worldBossNoticeText({ type: "open" }, zh), "副本王：蟻后出現了！到特殊副本參加討伐！");
  assert.equal(worldBossTickerText(open, at, zh, "world"), "世界王：蟻后出現中！ 65% · 42:00 · 到特殊副本參加");
  assert.equal(worldBossNoticeText({ type: "open" }, zh, "world"), "世界王：蟻后出現了！到特殊副本參加討伐！");
  assert.equal(worldBossNoticeText({ type: "phase", phase: 3 }, zh), "副本王 · 全服蟻后進入狂怒！");
  for (const [reward, item] of [[4146,"蟻后卡片"], [2234,"后冠"], [2235,"王冠"], [2615,"防禦戒指"]]) {
    const lastHit = { name: "小明", reward }, expected = `副本王 · 全服已擊敗蟻后！ 最後一擊: 小明，獲得[${item}]`;
    assert.equal(worldBossNoticeText({ type: "defeated", ...lastHit }, zh), expected);
    assert.equal(worldBossTickerText({ event: { result: "defeated", endedAt: at, lastHit } }, at, zh), expected);
  }
  assert.equal(worldBossNoticeText({ type: "defeated", name: "甲" }, zh), "副本王 · 全服已擊敗蟻后！ 最後一擊: 甲");
});

const claimId = n => n.toString(16).padStart(24, "0");

test("the service freezes the final top five, awards each once and exposes no claims in views", () => {
  let draws = 0, roll = 0;
  const boss = createWorldBoss({ now:()=>NOON + 2000, firstPool:600, random:()=>{ draws++; return roll; } });
  const eventId = boss.view().event.id;
  const claim = n => ({key:"anon:contributor-"+n, run:"run-rank-"+n, eventId, claimId:claimId(n)});
  for (let n=1; n<=6; n++) {
    const {key,run} = claim(n);
    assert.equal(boss.claimRankReward(claim(n)).status,"ineligible");
    boss.report({key,run,name:"同名",seq:1,points:100});
  }
  assert.equal(draws,1); // Last hit only. Status queries never consume a prize.
  assert.equal(boss.claimRankReward(claim(6)).status,"ineligible");
  assert.equal(boss.claimRankReward({...claim(1),run:"wrong-run"}).status,"ineligible");
  assert.equal(boss.claimRankReward({...claim(1),eventId:"T202612100400"}).status,"ineligible");
  for (const [n,value,id] of [[1,0,2234],[2,.399,2234],[3,.4,2235],[4,.699,2235],[5,.7,2615]]) {
    roll = value;
    const request = claim(n), award = boss.claimRankReward(request);
    assert.equal(award.status,"granted");
    assert.deepEqual(award.receipt,{eventId,run:request.run,claimId:request.claimId,rank:n,id});
    assert.deepEqual(boss.claimRankReward(request),{status:"replayed",receipt:award.receipt});
    assert.deepEqual(boss.claimRankReward({...request,claimId:claimId(n+10)}),{status:"claimed"});
  }
  assert.equal(draws,6);
  assert.doesNotMatch(JSON.stringify([boss.view(),boss.view(claim(1).key)]), /rankWinners|claimId|receipt|run-rank-|anon:/);
});

test("rank claims survive a restart and identity linking, and reset only for a new event", () => {
  const dir = mkdtempSync(join(tmpdir(),"wb-rank-"));
  try {
    let at = NOON + 302000;
    const options = { now:()=>at, file:join(dir,"state.json"), firstPool:400, random:()=>.45 };
    let boss = createWorldBoss(options);
    const eventId = boss.view().event.id;
    boss.report(report(PID,"old-fight",1,200));
    at += 1000;
    boss.report(report(PID,"new-fight",1,200));
    const request = {key:KEY,run:"new-fight",eventId,claimId:claimId(1)};
    assert.equal(boss.claimRankReward({...request,run:"old-fight"}).status,"ineligible");
    const award = boss.claimRankReward(request);
    assert.equal(award.status,"granted");
    // No manual save or timer between the first reply and the restart.
    boss = createWorldBoss({...options,random:()=>assert.fail("cannot reroll after restart")});
    assert.deepEqual(boss.claimRankReward(request),{status:"replayed",receipt:award.receipt});
    boss.link(KEY,"account:player");
    assert.deepEqual(boss.claimRankReward({...request,key:"account:player",claimId:claimId(2)}),{status:"claimed"});
    boss.save();
    at += 3600000;
    boss = createWorldBoss(options);
    assert.equal(boss.claimRankReward(request).status,"ineligible");
    const next = boss.view().event.id;
    boss.report(report(PID,"new-fight",1,900));
    for (let i=0; boss.view().event.left>0 && i<100; i++)
      boss.report(report("other-"+i,"other-run",1,Math.min(700,boss.view().event.left)));
    assert.equal(boss.claimRankReward({...request,eventId:next}).status,"granted");
  } finally { rmSync(dir,{recursive:true,force:true}); }
});

test("rank rewards fail closed on snapshot errors and old completed events", () => {
  const dir = mkdtempSync(join(tmpdir(),"wb-rank-write-"));
  try {
    const file = join(dir,"state.json"), options = { now:()=>NOON+2000, firstPool:100, file };
    const boss = createWorldBoss(options);
    boss.report(report(PID,"real-run",1,100));
    const request = {key:KEY,run:"real-run",eventId:boss.view().event.id,claimId:claimId(1)};
    mkdirSync(file+".tmp");
    assert.deepEqual(boss.claimRankReward(request),{status:"unavailable"});
    rmSync(file+".tmp",{recursive:true});
    assert.equal(boss.claimRankReward(request).status,"granted");
    const snapshot = JSON.parse(readFileSync(file,"utf8"));
    delete snapshot.event.rankWinners;
    writeFileSync(file,JSON.stringify(snapshot));
    assert.deepEqual(createWorldBoss(options).claimRankReward(request),{status:"ineligible"});
    const escaped = createWorldBoss({now:()=>NOON+2000,firstPool:200});
    escaped.report(report(PID,"real-run",1,100));
    assert.deepEqual(escaped.claimRankReward(request,NOON+1800000),{status:"ineligible"});
  } finally { rmSync(dir,{recursive:true,force:true}); }
});

test("concurrent HTTP claims grant once, ignore client-selected prizes and require the private run", async t => {
  const boss = createWorldBoss({now:()=>NOON+2000,firstPool:200,random:()=>.5});
  const app = createPartyServer({worldBoss:boss}), base = await app.listen();
  t.after(()=>app.close());
  const url = base+"/world-boss/rank-reward";
  const post = value => fetch(url,{method:"POST",headers:{"content-type":"application/json",origin:"http://localhost:8888"},body:JSON.stringify(value)});
  const request = {kind:"anon", id:PID, run:"real-run", eventId:boss.view().event.id, claimId:claimId(1), rank:5, item:4146};
  boss.report(report(PID,request.run,1,200));
  assert.equal((await fetch(url)).status,404);
  for (const change of [{run:null},{claimId:undefined},{claimId:"x"},{eventId:"bad"},{id:[PID]}])
    assert.equal((await post({...request,...change})).status,400);
  assert.equal((await post({...request,kind:"account"})).status,401);
  for (const change of [{id:OTHER,key:KEY},{run:"fake-run"}])
    assert.deepEqual(await (await post({...request,...change})).json(),{status:"ineligible"});
  const replies = await Promise.all(Array.from({length:12},async (_,i)=>{
    const response = await post({...request,claimId:claimId(i+1)});
    assert.equal(response.status,200);
    return response.json();
  }));
  const grants = replies.filter(r=>r.status==="granted");
  assert.equal(grants.length,1);
  assert.equal(grants[0].receipt.rank,1);
  assert.equal(grants[0].receipt.id,2235);
  assert.equal(replies.filter(r=>r.status==="claimed" && !r.receipt).length,11);
  const replay = await (await post({...request,claimId:grants[0].receipt.claimId})).json();
  assert.deepEqual(replay,{status:"replayed",receipt:grants[0].receipt});
});

test("a returning hunter binds a zero-damage run and recovers a lost private rank receipt without storage", async t => {
  const storage = Object.getOwnPropertyDescriptor(globalThis,"localStorage");
  Object.defineProperty(globalThis,"localStorage",{configurable:true,get(){throw Error("storage blocked");}});
  t.after(()=>{
    if (storage) Object.defineProperty(globalThis,"localStorage",storage);
    else delete globalThis.localStorage;
  });
  const boss = createWorldBoss({now:()=>NOON+60000,firstPool:500,random:()=>.5});
  boss.report(report(PID,"previous",1,450));
  const claims = [];
  const run = createWorldBossRun({ endpoint:"local",pid:PID,name:"甲",view:boss.view(KEY),
    fetchImpl:async (url, {body})=>{
      const request=JSON.parse(body);
      if (url === "local/rank-reward") {
        claims.push(request.claimId);
        const result = boss.claimRankReward({...request,key:KEY});
        if (claims.length === 1) throw Error("response lost");
        return Response.json(result);
      }
      const report = request.run && boss.report({...request,key:KEY});
      return Response.json({...boss.view(KEY),report});
    }});
  await run.flush();
  assert.equal(boss.view(KEY).me.points,450);
  boss.report(report(OTHER,"last-hitter",1,50));
  await run.flush();
  run.ended="defeated";
  const saved=[];
  await saveMayaRewards(run, prize=>{saved.push(prize);return true;});
  assert.equal(claims.length,2);
  assert.equal(claims[0],claims[1]);
  assert.deepEqual(saved,[{rank:1,id:2235,quality:5}]);
  await saveMayaRewards(run, prize=>saved.push(prize));
  assert.equal(saved.length,2);
  assert.equal(saved[1],null);
  assert.notEqual(claims[2],claims[0]);
  const zh = (es,en,zh)=>zh;
  assert.match(mayaPrizesHtml(zh), /貢獻獎.*前 5 名.*一件 T4 聖物裝備/);
  const html = worldBossResultHtml({...run,rankReward:saved[0]},zh);
  assert.match(html,/<small>貢獻獎<\/small><strong>王冠<\/strong>/);
  assert.match(html,/目前名次<\/span><b>#1 \/ 2/);
});

test("unfinished, replaced, ineligible or stale settlements skip only the contribution prize", async () => {
  const event = { id:"hunt",result:"defeated" }, state = {event,me:{rank:1,points:1000}};
  let calls = 0;
  const run = {mode:"dungeon",joined:true,eventId:"hunt",ended:"defeated",state,claimRankReward(){calls++;}};
  for (const change of [
    { joined:false }, { closed:true }, { replaced:true }, { ended:"time" }, { ended:"dead" }, { ended:"escaped" },
    { eventId:"previous" }, { eventId:null }, { state:null }, { state:{event} },
    ...[null,"escaped"].map(result=>({state:{...state,event:{...event,result}}})),
    ...[null,0,-1,1.5,"2",6].map(rank=>({state:{event,me:{rank}}})),
  ]) {
    const saved=[];
    await saveMayaRewards({...run,...change},item=>saved.push(item));
    assert.deepEqual(saved,[null]);
  }
  assert.equal(calls,0);
});

test("no client roll on network, legacy server or invalid claim replies, and regular loot saves once", async () => {
  const state = { active:false,event:{id:"T202612110400",result:"defeated"},me:{rank:2} };
  for (const response of [
    ()=>{throw Error("offline");}, ()=>new Response(null,{status:404}), ()=>Response.json(state),
    receipt=>Response.json({status:"granted",receipt:{...receipt,rank:1}}),
    receipt=>Response.json({status:"granted",receipt:{...receipt,id:4146}}),
    receipt=>Response.json({status:"granted",receipt:{...receipt,claimId:claimId(0)}}),
    receipt=>Response.json({status:"replayed",receipt}),
  ]) {
    const run=createWorldBossRun({endpoint:"local",pid:OTHER,name:"乙",view:state,
      fetchImpl:async (_, {body})=>response({...JSON.parse(body),rank:2,id:2234})});
    run.joined=true; run.ended="defeated";
    const saved=[];
    await saveMayaRewards(run,item=>saved.push(item));
    assert.deepEqual(saved,[null]);
    assert.equal(run.rankClaimFailed,true);
    assert.match(worldBossResultHtml(run,(es,en,zh)=>zh),/貢獻獎未取得伺服器確認/);
  }
});

test("the last hit has one card slot and three equal gear slots in ten", () => {
  const samples = Array.from({ length: 100 }, (_, i) => worldBossLastHitItem(() => i / 100));
  assert.deepEqual([4146,2234,2235,2615].map(id => samples.filter(v => v === id).length), [10,30,30,30]);
});

test("only the winning batch can recover the same reward after a lost response and restart", async () => {
  const folder = mkdtempSync(join(tmpdir(), "world-boss-last-")), file = join(folder, "state.json");
  try {
    let draws = 0, lost = true;
    const opts = { now: () => NOON + 120000, firstPool: 100, file, random: () => { draws++; return .6; } };
    let boss = createWorldBoss(opts);
    const view = boss.view(KEY), eventId = view.event.id;
    const notices = [];
    boss.subscribe((type, data) => { if (data.type === "defeated") notices.push(data); });
    const fetchImpl = async (_, {body}) => {
      const request = validWorldBossRequest(JSON.parse(body));
      const result = request.run ? boss.report({ ...request, key: KEY }) : null;
      if (lost) {
        lost = false;
        boss = createWorldBoss(opts);
        throw Error("lost the winning reply");
      }
      return { ok:true, json:async () => ({...boss.view(KEY),report:result}) };
    };
    const run = createWorldBossRun({endpoint:"local",pid:PID,name:"小明",job:"knight",view,fetchImpl});
    run.add(500);
    await run.flush();
    assert.equal(run.failures, 1);
    assert.equal(boss.view().event.lastHit.reward, 2235);
    assert.equal(notices.length, 1);
    assert.equal(notices[0].reward, 2235);
    assert.doesNotMatch(JSON.stringify([notices,boss.view()]), /winningReport|player-aaaaaaaaaaaa|anon:|lastHitReward/);
    for (const [pid, runId, seq] of [[OTHER,run.id,1],[PID,"other-run",1],[PID,run.id,2]]) {
      const other = boss.report(report(pid,runId,seq,500,"小明"));
      assert.equal(other.lastHitReward, undefined);
    }
    const settled = run.settle();
    assert.equal(run.settle(), settled);
    await settled;
    await run.flush();
    assert.equal(draws, 1);
    assert.equal(run.eventId,eventId);
    assert.equal(run.lastHitReward,2235);
    assert.equal(run.sent,500);
    assert.equal(run.outstanding,0);
    assert.match(worldBossResultHtml(run, (es,en,zh)=>zh), /最後一擊獎勵.*王冠/);
  } finally { rmSync(folder, { recursive:true, force:true }); }
});

test("stale hunt points cannot win a later event", () => {
  const boss = createWorldBoss({times:"always",firstPool:100,random:()=>assert.fail("unexpected draw")});
  const eventId = boss.view(null,NOON).event.id;
  assert.equal(boss.report({...report(PID,"run-stale",1,500),eventId},NOON+36e5).reason,"closed");
  assert.equal(boss.view(null,NOON+36e5).event.players,0);
});

test("settlement drains a failed in-flight batch before sending any remaining damage", async () => {
  let at = NOON + 60000;
  const boss = createWorldBoss({now:()=>at,firstPool:100,random:()=>0});
  const sent = [];
  const run = createWorldBossRun({ endpoint:"local",pid:PID,name:"甲",job:"knight",view:boss.view(KEY),
    fetchImpl:async (_, {body})=>{
      const request=validWorldBossRequest(JSON.parse(body));
      sent.push(request.seq);
      if(sent.length===1)throw Error("offline");
      if(request.seq===2)at+=500;
      const result=boss.report({...request,key:KEY});
      return {ok:true,json:async()=>({...boss.view(KEY),report:result})};
    }});
  run.add(10);
  run.flush();
  run.add(500);
  await run.settle();
  assert.deepEqual(sent,[1,1,2]);
  assert.equal(run.lastHitReward,4146);
  assert.equal(run.over(),"defeated");
  assert.equal(run.finished,true);
  await run.settle();
  assert.deepEqual(sent,[1,1,2]);
});

test("24 hunters behind Caddy can each report every two seconds, with 600 POSTs per IP per minute", async t => {
  let at = NOON;
  const now = () => at, boss = createWorldBoss({ now });
  const app = createPartyServer({ worldBoss: boss, now, trustedProxies: ["127.0.0.1"] });
  const base = await app.listen();
  t.after(() => app.close());
  const post = async (i, seq) => {
    const headers = { "x-forwarded-for": "192.0.2." + i, origin: "http://127.0.0.1:8765", "content-type": "application/json" };
    const body = JSON.stringify(ask("player-number-000" + i, "run-0001", seq, 1));
    const response = await fetch(base + "/world-boss", { method: "POST", headers, body });
    await response.text();
    return response;
  };
  for (let seq = 1; seq <= 30; seq++) {
    at = NOON + seq * 2000;
    const replies = await Promise.all(Array.from({length:24}, (_, i) => post(i + 1, seq)));
    assert.ok(replies.every(response => response.status === 200));
  }
  assert.equal(boss.view().event.left, 90000 - 720);
  for (let i = 31; i <= 600; i++) assert.equal((await post(1, i)).status, 200);
  const blocked = await post(1, 601);
  assert.equal(blocked.status, 429);
  assert.equal(blocked.headers.get("retry-after"), "2");
  assert.equal(blocked.headers.get("access-control-expose-headers"), "Retry-After");
  assert.equal((await post(2, 31)).status, 200);
  at += 2000;
  assert.equal((await post(1, 601)).status, 200);
});

test("HTTP throttling retries the batch and sends new damage once under the event cap", async t => {
  t.mock.timers.enable({ apis: ["Date"], now: NOON });
  const boss = createWorldBoss({ now: () => Date.now() }), sent = [];
  const run = createWorldBossRun({ endpoint: "local", pid: PID, name: "甲", view: boss.view(KEY),
    fetchImpl: async (_, {body}) => {
      const request = validWorldBossRequest(JSON.parse(body));
      if (!request.run) return Response.json(boss.view(KEY));
      sent.push([request.seq, request.points, request.burrows]);
      if (sent.length === 1) return new Response(null, {status:429,headers:{"Retry-After":"12"}});
      const report = boss.report({...request,key:KEY});
      return Response.json({...boss.view(KEY),report});
    }});
  run.add(300); run.burrow();
  await run.flush();
  assert.equal(run.error, "rate");
  assert.equal(run.retryAt, NOON + 12000);
  run.add(1600);
  for (let i = 0; i < 5; i++) { t.mock.timers.tick(2000); await run.flush(); }
  assert.equal(sent.length, 1);
  assert.equal(run.outstanding, 1900);
  t.mock.timers.tick(2000);
  await run.flush();
  assert.equal(run.error, null);
  for (let i = 0; i < 3; i++) { t.mock.timers.tick(2000); await run.flush(); }
  assert.deepEqual(sent, [[1,300,1], [1,300,1], [2,1600,0]]);
  // The new batch spans seconds 12–14, so the average rate is the rate at 13s.
  assert.ok(Math.abs(run.sent - (300 + 2 * (220 + 80 * 13 / 300))) < 1e-9);
  assert.equal(run.earned, 1900);
  assert.equal(run.outstanding, 0);
  assert.equal(boss.view(KEY).me.points, 746);
  assert.equal(boss.view().event.feed.filter(entry => entry.type === "burrow").length, 1);
});

test("a lost partial receipt survives restart and only fresh damage gets a new sequence", async () => {
  const folder = mkdtempSync(join(tmpdir(), "wb-receipt-"));
  try {
    let at = NOON + 302000;
    const options = { file:join(folder,"state.json"),now:()=>at };
    let boss = createWorldBoss(options);
    const sent = [];
    const run = createWorldBossRun({ endpoint:"local",pid:PID,name:"甲",view:boss.view(KEY),
      fetchImpl:async (_, {body})=>{
        const request = validWorldBossRequest(JSON.parse(body));
        sent.push([request.seq,request.points]);
        const report = boss.report({...request,key:KEY});
        if (sent.length === 2) {
          assert.equal(report.accepted,150);
          boss.save(); boss = createWorldBoss(options);
          throw Error("lost response");
        }
        return Response.json({...boss.view(KEY),report});
      }});
    run.add(600); await run.flush();
    at += 500;
    run.add(500); await run.flush();
    assert.equal(run.error, "network");
    run.add(40);
    at += 4000;
    await run.flush();
    assert.equal(run.sent, 750);
    assert.equal(run.outstanding, 40);
    await run.flush();
    assert.deepEqual(sent, [[1,600],[2,500],[2,500],[3,40]]);
    assert.equal(run.earned, 1140);
    assert.equal(run.sent, 790);
    assert.equal(boss.view().event.left, 90000 - 790);
    assert.doesNotMatch(JSON.stringify(boss.view()), /lastAccepted|previousAccepted/);
  } finally { rmSync(folder, {recursive:true,force:true}); }
});

test("a failed response distinguishes service, network, timeout and rate errors", async () => {
  const ask = impl => askWorldBoss("local", {}, impl);
  assert.equal((await ask(async () => new Response(null,{status:503}))).error, "server");
  assert.equal((await ask(async () => {throw new TypeError("offline");})).error, "network");
  assert.equal((await ask(async () => {throw new DOMException("timeout","TimeoutError");})).error, "timeout");
  assert.equal((await ask(async () => new Response(null,{status:400}))).error, "rejected");
  assert.deepEqual(await ask(async () => new Response(null,{status:429})), {error:"rate",retryAfter:2});
});

test("settlement respects Retry-After but cannot use future time to cash in capped damage", async t => {
  t.mock.timers.enable({apis:["Date","setTimeout"], now:NOON});
  const boss = createWorldBoss({now:()=>Date.now()});
  const sent = [];
  const run = createWorldBossRun({endpoint:"local",pid:PID,name:"甲",view:boss.view(KEY),
    fetchImpl:async (_, {body})=>{
      const request = validWorldBossRequest(JSON.parse(body));
      sent.push([request.seq,request.points]);
      if (sent.length === 1) return new Response(null, {status:429,headers:{"Retry-After":"1"}});
      return Response.json({report:boss.report({...request,key:KEY}),...boss.view(KEY)});
    }});
  run.add(1240);
  const settling = run.settle();
  const step = async ms => { t.mock.timers.tick(ms); await new Promise(resolve=>setImmediate(resolve)); };
  await step(0);
  assert.equal(run.error,"rate");
  await step(1000);
  await settling;
  assert.ok(Math.abs(run.sent - (220 + 2 / 15)) < 1e-9);
  assert.deepEqual(sent, [[1,1240],[1,1240]]);
  const html = worldBossResultHtml(run, (es,en,zh) => zh);
  assert.match(html, /本場討伐點<\/span><b>1,240<\/b><small>實際計入 220/);
  assert.doesNotMatch(html, /未完成補送/);
  assert.equal(run.outstanding,0);
  assert.equal(run.failures,0);
});

test("a long throttle at settlement reports the unconfirmed points without retrying beyond the deadline", async () => {
  const boss = createWorldBoss({now:()=>NOON});
  let calls = 0;
  const run = createWorldBossRun({ endpoint:"local",pid:PID,name:"甲",view:boss.view(KEY),
    fetchImpl:async () => { calls++; return new Response(null,{status:429,headers:{"Retry-After":"25"}}); }});
  run.add(100);
  await run.flush();
  await run.settle();
  await run.flush();
  assert.equal(calls,1);
  assert.equal(run.outstanding,100);
  const html = worldBossResultHtml(run, (es,en,zh) => zh);
  assert.match(html,/伺服器限流.*未能確認/);
  assert.doesNotMatch(html,/連線中斷|正在重試/);
});

test("a zero-credit receipt is final and a replaced run cannot send new points", async () => {
  let at = NOON + 302000;
  const boss = createWorldBoss({now:()=>at}), submitted = [];
  const run = createWorldBossRun({endpoint:"local",pid:PID,name:"甲",view:boss.view(KEY),
    fetchImpl:async (_, {body})=>{
      const request = validWorldBossRequest(JSON.parse(body));
      const report = request.run && boss.report({...request,key:KEY});
      if (request.run) submitted.push([request.seq,request.points,report.reason]);
      return Response.json({...boss.view(KEY), report});
    }});
  run.add(600); await run.flush();
  run.add(500); await run.flush();
  assert.equal(run.outstanding, 0);
  at += 2000;
  await run.flush();
  assert.equal(run.sent,600);
  boss.report(report(PID,"other-tab",1,1));
  at += 3000;
  run.add(60); await run.flush();
  assert.equal(run.replaced,true);
  run.add(250); await run.flush();
  await run.settle();
  assert.deepEqual(submitted, [[1,600,"ok"],[2,500,"capped"],[3,60,"replaced"]]);
  assert.equal(boss.view(KEY).me.points,601);
});
