// Completed hunts are immutable. Browser loot reports can arrive after the
// victory countdown, and never contribute to scores or the server's draw.
import { createHash } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { MAYA_CARD, MAYA_LAST_HIT_GEAR } from "../ro-survivors-frontend-2026-12-02/standalone-world-boss-protocol.js";

const digest = value => createHash("sha256").update(value).digest("hex");
const runKey = (key, run) => digest(JSON.stringify([key, run]));
const validGear = item => Array.isArray(item) && item.length === 2 &&
  MAYA_LAST_HIT_GEAR.includes(item[0]) && [3, 4, 5].includes(item[1]);
const validEgg = item => Array.isArray(item) && item.length === 2 && item[0] === 9149 && item[1] === 0;

function validLoot(value) {
  return value && Number.isInteger(value.burrows) && value.burrows >= 0 && value.burrows <= 300 &&
    Array.isArray(value.drops) && value.drops.length <= value.burrows && value.drops.every(validGear) &&
    Array.isArray(value.picked) && value.picked.length <= 300 && value.picked.every(validGear) &&
    (value.participation === null || validEgg(value.participation) || validGear(value.participation)) &&
    (value.rank === null || (validGear(value.rank) && value.rank[1] === 5)) &&
    (value.lastHit === null || value.lastHit === MAYA_CARD || MAYA_LAST_HIT_GEAR.includes(value.lastHit));
}

const totals = () => ({ registered: 0, reported: 0, burrows: 0, drops: [], picked: [], participation: [], rank: [], lastHitReported: false });
function countLoot(total, row) {
  total.registered++;
  if (!row.loot) return;
  total.reported++;
  const loot = JSON.parse(row.loot);
  total.burrows += loot.burrows;
  total.lastHitReported ||= !!loot.lastHit;
  for (const source of ["drops","picked","participation","rank"]) {
    const items = source === "drops" || source === "picked" ? loot[source] : [loot[source]];
    for (const item of items) {
      if (!item) continue;
      const [id, quality] = item;
      const prior = total[source].find(x => x.id === id && x.quality === quality);
      if (prior) prior.count++;
      else total[source].push({ id, quality, count: 1 });
    }
  }
}

function summary(row) {
  const { id, startsAt, endsAt, endedAt, result, max, left, nextPool, players } = row;
  return { id, startsAt, endsAt, endedAt, result, max, left, nextPool, players,
    lastHit: row.winnerName == null ? null : {
      name: row.winnerName, job: row.winnerJob, rank: row.winnerRank, reward: row.reward,
    } };
}

export function createWorldBossHistory(file) {
  const db = new DatabaseSync(file ? file + ".history.sqlite" : ":memory:");
  db.exec(`
    CREATE TABLE IF NOT EXISTS hunts (
      id TEXT PRIMARY KEY, startsAt INTEGER NOT NULL, endsAt INTEGER, endedAt INTEGER,
      result TEXT NOT NULL, max REAL, left REAL, nextPool REAL, players INTEGER,
      winnerName TEXT, winnerJob TEXT, winnerRank INTEGER, reward INTEGER, winningRun TEXT
    );
    CREATE INDEX IF NOT EXISTS recent ON hunts(startsAt DESC);
    CREATE TABLE IF NOT EXISTS scores (
      event TEXT, rank INTEGER, player TEXT, name TEXT, job TEXT, points REAL, pooled REAL,
      PRIMARY KEY (event, rank), UNIQUE (event, player)
    );
    CREATE TABLE IF NOT EXISTS runs (
      event TEXT, run TEXT, player TEXT, loot TEXT, PRIMARY KEY(event,run)
    );
    CREATE INDEX IF NOT EXISTS playerRuns ON runs(event,player);
  `);
  const addHunt = db.prepare("INSERT OR IGNORE INTO hunts VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)");
  const addScore = db.prepare("INSERT INTO scores VALUES (?,?,?,?,?,?,?)");
  const register = db.prepare("INSERT OR IGNORE INTO runs(event,run,player) VALUES (?,?,?)");
  const lookup = db.prepare("SELECT * FROM hunts WHERE id=?");
  const runLookup = db.prepare("SELECT loot FROM runs WHERE event=? AND run=?");
  const store = db.prepare("UPDATE runs SET loot=? WHERE event=? AND run=? AND loot IS NULL");
  const rankOf = db.prepare("SELECT rank FROM scores WHERE event=? AND player=?");

  let stats;
  const boards = new Map();
  function archive(event, ranked, nextPool) {
    const hit = event.winningReport, winner = event.lastHit;
    const index = hit ? ranked.findIndex(p => p.key === hit.key || p.ids?.includes(hit.key)) : -1;
    db.exec("BEGIN");
    try {
      const { changes } = addHunt.run(event.id, event.startsAt, event.endsAt, event.endedAt ?? null,
        event.result, event.max, event.left, nextPool, ranked.length, winner?.name ?? null, winner?.job ?? null,
        index < 0 ? null : index + 1, winner?.reward ?? null, hit ? runKey(hit.key, hit.run) : null);
      if (changes) ranked.forEach((p, i) => {
        addScore.run(event.id, i + 1, digest(p.key), p.name, p.job, p.points, p.pooled);
      });
      db.exec("COMMIT");
      if (changes) { stats = null; boards.clear(); }
    } catch (error) {
      db.exec("ROLLBACK");
      throw error;
    }
  }

  // Registration piggybacks on the run's initial status lookup. A player
  // present at defeat can receive participation gear even with zero points.
  function join(eventId, key, run) {
    register.run(eventId, runKey(key, run), digest(key));
  }
  function receive(eventId, key, run, loot) {
    if (!validLoot(loot)) return false;
    const id = runKey(key, run);
    const row = runLookup.get(eventId, id);
    if (!row) return false;
    const payload = JSON.stringify({ burrows: loot.burrows, drops: loot.drops, picked: loot.picked,
      participation: loot.participation, rank: loot.rank, lastHit: loot.lastHit });
    if (row.loot) return row.loot === payload;
    if (loot.participation || loot.rank || loot.lastHit) {
      const hunt = lookup.get(eventId);
      if (hunt?.result !== "defeated") return false;
      if (loot.lastHit && (hunt.winningRun !== id || hunt.reward !== loot.lastHit)) return false;
      if (loot.rank && !(rankOf.get(eventId, digest(key))?.rank <= 5)) return false;
    }
    return store.run(payload, eventId, id).changes === 1;
  }

  function drawStats() {
    const counts = Object.fromEntries([MAYA_CARD, ...MAYA_LAST_HIT_GEAR].map(id => [id, 0]));
    let streak = 0, longest = 0, lastCardAt = null, draws = 0, unknown = 0;
    for (const row of db.prepare("SELECT reward, endedAt FROM hunts WHERE result='defeated' ORDER BY startsAt").iterate()) {
      if (!Object.hasOwn(counts, row.reward)) { unknown++; streak = 0; continue; }
      draws++;
      counts[row.reward]++;
      if (row.reward === MAYA_CARD) { streak = 0; lastCardAt = row.endedAt; }
      else longest = Math.max(longest, ++streak);
    }
    return { draws, counts, unknown, streak, longest, lastCardAt };
  }

  function list(limit, offset) {
    const events = db.prepare("SELECT * FROM hunts ORDER BY startsAt DESC LIMIT ? OFFSET ?").all(limit, offset).map(summary);
    stats ??= drawStats();
    return { total: db.prepare("SELECT count(*) AS n FROM hunts").get().n, offset, events, lastHitStats: stats };
  }

  function detail(eventId, limit, offset) {
    const row = lookup.get(eventId);
    if (!row) return null;
    const clientLoot = totals(), byPlayer = new Map();
    for (const r of db.prepare("SELECT player,loot FROM runs WHERE event=?").iterate(eventId)) {
      countLoot(clientLoot, r);
      if (!byPlayer.has(r.player)) byPlayer.set(r.player, totals());
      countLoot(byPlayer.get(r.player), r);
    }
    const ranking = db.prepare("SELECT * FROM scores WHERE event=? ORDER BY rank LIMIT ? OFFSET ?").all(eventId, limit, offset)
      .map(p => ({ rank:p.rank, name:p.name, job:p.job, points:Math.floor(p.points), pooled:Math.floor(p.pooled),
        share: p.pooled / row.max, clientLoot:byPlayer.get(p.player) ?? null }));
    return { event: summary(row), offset, ranking, clientLoot };
  }

  // Group by private identity, even for identical display names. Show the
  // latest name/job used by the player in the selected period.
  function leaderboard(since, metric, limit, offset) {
    if (!["points","lastHits","cards"].includes(metric)) throw new RangeError("Invalid board");
    // Reuse a hot NPC page until the next minute or the next hunt result.
    const key = [since,metric,limit,offset].join(":");
    if (boards.has(key)) return boards.get(key);
    const rows = db.prepare(`
      WITH entries AS (
        SELECT s.*, h.startsAt, h.winnerRank, h.reward,
          row_number() OVER (PARTITION BY s.player ORDER BY h.startsAt DESC) AS latest
        FROM scores s JOIN hunts h ON h.id=s.event WHERE h.startsAt>=?
      ), totals AS (
        SELECT player, max(CASE WHEN latest=1 THEN name END) AS name, max(CASE WHEN latest=1 THEN job END) AS job,
          sum(points) AS points, sum(pooled) AS pooled, count(*) AS hunts,
          sum(CASE WHEN rank=winnerRank THEN 1 ELSE 0 END) AS lastHits,
          sum(CASE WHEN rank=winnerRank AND reward=? THEN 1 ELSE 0 END) AS cards
        FROM entries GROUP BY player
      )
      SELECT name,job,points,pooled,hunts,lastHits,cards FROM totals WHERE ${metric}>0
      ORDER BY ${metric} DESC, points DESC, player LIMIT ? OFFSET ?
    `).all(since, MAYA_CARD, limit+1, offset);
    const page = { since, by:metric, offset, hasMore:rows.length>limit, ranking:rows.slice(0,limit).map((p,i) =>
      ({ ...p, rank:offset+i+1, points:Math.floor(p.points), pooled:Math.floor(p.pooled) })) };
    if (boards.size >= 48) boards.delete(boards.keys().next().value);
    boards.set(key, page);
    return page;
  }
  return { archive, join, receive, list, detail, leaderboard, close: () => db.close() };
}
