// Boss event rules shared by the browser and the battle service
// (server/world-boss.mjs). The damage each player deals, as "討伐點" (hunt
// points), comes off one server-wide pool. Design: docs/world-boss-design.md.

// Two separate events with the same rules, each with its own pool, ranking,
// rewards and timetable:
// - world (世界王): everyone shares one map (standalone-world-boss-arena-protocol.js);
// - dungeon (副本王): the original event. Each player or party fights in their own
//   copy. It keeps the original /world-boss address, so its saved records, its
//   settings and game pages cached before the split go on working.
// The rewards are separate so that one event can be tuned without the other.
// attack and size multiply the queen's own damage and body (worldBossQueen in
// build/main); the soldiers she calls are the same in both. They are defaults:
// the dashboard can change them (server/world-boss-settings.mjs), and the event
// then carries the values in force (bossStrength).
// boss names the queen in every title (bossTitle in standalone-world-boss.js).
// Hints in the wiki (mayaLastHitHint in build/main) state the numbers they share.
export const BOSS_MODES = Object.freeze({
  world: Object.freeze({ boss: "maya", path: "shared-boss", startMinute: 30, attack: 3, size: 1.5, rewards: Object.freeze({ lastHitCard: .1, rankLimit: 5, burrowLoot: .1 }) }),
  dungeon: Object.freeze({ boss: "maya", path: "world-boss", startMinute: 0, attack: 1, size: 1, rewards: Object.freeze({ lastHitCard: .1, rankLimit: 5, burrowLoot: .1 }) }),
});

// The multipliers of the current hunt. An older service does not send them.
export function bossStrength(mode, event) {
  const { attack, size } = BOSS_MODES[mode], sent = event?.strength;
  const pick = (value, fallback) => Number.isFinite(value) && value > 0 && value <= 50 ? value : fallback;
  return { attack: pick(sent?.attack, attack), size: pick(sent?.size, size) };
}

// Taking a whole bar off your own queen is 1000 points, whatever her HP.
export const WORLD_BOSS_POINTS_PER_BAR = 1000;
// When her bar empties she burrows, comes back at full HP, and this is added.
export const WORLD_BOSS_BURROW_BONUS = 200;
// Real seconds from the shared event opening. Joining or restarting a run
// does not reset the rate.
export const WORLD_BOSS_INITIAL_POINTS_PER_SEC = 220;
export const WORLD_BOSS_MAX_POINTS_PER_SEC = 300;
export const WORLD_BOSS_RAMP_SECS = 300;
// Who reports: an anonymous id per browser profile now; accounts later. The
// service turns {kind, id} into its player key ("anon:…", "account:…").
export const WORLD_BOSS_KINDS = Object.freeze(["anon", "account"]);
export const WORLD_BOSS_REPORT_SECS = 2;
// Personal countdown in game seconds. The shared hunt uses a separate real-time clock.
export const WORLD_BOSS_RUN_SECS = 15 * 60;
// Solo and party hunts use the same fixed battle speed. Reports use real time.
export const WORLD_BOSS_PACE = 2;
// The service keeps the latest happenings of an event (who made the queen burrow,
// phase changes, the last hit) so every player sees that others are fighting too.
export const WORLD_BOSS_FEED_KEEP = 30;
export const WORLD_BOSS_FEED_SHOWN = 12;
// The south gate subscribes to announcements from the battle service: the coming
// event this many minutes ahead, its start, and these feed entries (not every join
// or burrow). The single-player fountain plaza does not subscribe.
export const WORLD_BOSS_NOTICE_MINUTES = 15;
// After an event ends the south gate shows how it ended for this long.
export const WORLD_BOSS_RESULT_MINUTES = 15;
export const WORLD_BOSS_NOTICES = Object.freeze(["phase", "low", "defeated", "escaped"]);
// One server-side draw for the winning report. The separate participation roll
// has different weights and can never award the card.
export const MAYA_CARD = 4146;
export const MAYA_LAST_HIT_GEAR = Object.freeze([2234, 2235, 2615]);
export function worldBossLastHitItem(random = Math.random, card = BOSS_MODES.dungeon.rewards.lastHitCard) {
  const roll = random(), each = (1 - card) / 3;
  if (roll < card) return MAYA_CARD;
  return MAYA_LAST_HIT_GEAR[roll < card + each ? 0 : roll < card + 2 * each ? 1 : 2];
}
// Burrows and participation use this table locally. The battle service
// uses it for the top-five contribution award, independently of the last hit.
export const WORLD_BOSS_RANK_LIMIT = BOSS_MODES.dungeon.rewards.rankLimit;
export const MAYA_WORLD_LOOT = Object.freeze([
  Object.freeze({ id: 2234, weight: 4 }), // Tiara
  Object.freeze({ id: 2235, weight: 3 }), // Crown
  Object.freeze({ id: 2615, weight: 3 }), // Safety Ring
]);
export function mayaWorldGear(random = Math.random) {
  const total = MAYA_WORLD_LOOT.reduce((sum, item) => sum + item.weight, 0);
  let roll = random() * total;
  for (const item of MAYA_WORLD_LOOT) if ((roll -= item.weight) < 0) return item.id;
  return MAYA_WORLD_LOOT.at(-1).id;
}

// The stream's state is sent at most this often, and only when it changed.
export const WORLD_BOSS_STREAM_SECS = 5;
// The shared pool is announced once when it drops to this share.
export const WORLD_BOSS_LOW_SHARE = .1;
// Burrows one report may claim; each needs a full bar of damage, so a couple per
// two-second report is already generous.
export const WORLD_BOSS_MAX_BURROWS = 3;
// Phases of the shared pool, the same thresholds as the practice queen's HP.
export const WORLD_BOSS_PHASES = Object.freeze({ eggs: .66, enraged: .33 });
export const WORLD_BOSS_FIRST_POOL = 90000;
// The pool never drops below this. Raised 50 times (from 1000) after a pool at the
// old floor lasted about 30 s against twenty players; a saved pool from before is
// multiplied by WORLD_BOSS_POOL_SCALE once when the service loads it.
export const WORLD_BOSS_MIN_POOL = 50000;
// With a pool that grows with the crowd, every hunter who has earned this many
// points (one solo bar) brings their own part of HP. The part is calibrated
// like a whole pool, from this first value.
export const WORLD_BOSS_CROWD_POINTS = 1000;
export const WORLD_BOSS_FIRST_PART = 50000;
export const WORLD_BOSS_MIN_PART = 5000;
export const WORLD_BOSS_POOL_SCALE = 50;
// An hourly start and the length of the hunt are independent.
export const WORLD_BOSS_DEFAULT_TIMES = "always";
export const WORLD_BOSS_DEFAULT_MINUTES = 30;

const ID = /^[A-Za-z0-9_-]{16,64}$/, RUN = /^[A-Za-z0-9_-]{8,40}$/;

// A fresh claim ID belongs to one settlement attempt, including its retries.
// The service supplies the player key, final rank and prize.
export function validWorldBossRankClaim(value) {
  if (!value || !WORLD_BOSS_KINDS.includes(value.kind) ||
      typeof value.id !== "string" || !ID.test(value.id) ||
      typeof value.run !== "string" || !RUN.test(value.run) ||
      typeof value.eventId !== "string" || !/^T?\d{12}$/.test(value.eventId) ||
      typeof value.claimId !== "string" || !/^[a-f0-9]{24}$/.test(value.claimId)) return null;
  const { kind, id, run, eventId, claimId } = value;
  return { kind, id, run, eventId, claimId };
}

export function worldBossShare(left, max) {
  return max > 0 ? Math.max(0, Math.min(1, left / max)) : 0;
}

export function worldBossPhase(share) {
  return share <= WORLD_BOSS_PHASES.enraged ? 3 : share <= WORLD_BOSS_PHASES.eggs ? 2 : 1;
}

// Points for damage on one's own queen: a share of her bar, scaled to 1000.
export function worldBossPoints(damage, maxHp) {
  return maxHp > 0 && damage > 0 ? damage / maxHp * WORLD_BOSS_POINTS_PER_BAR : 0;
}

// The dashboard can change all three: first and max in points, ramp in seconds.
export const WORLD_BOSS_RATE = Object.freeze({
  first: WORLD_BOSS_INITIAL_POINTS_PER_SEC, max: WORLD_BOSS_MAX_POINTS_PER_SEC, ramp: WORLD_BOSS_RAMP_SECS,
});
export function worldBossPointsPerSecond(elapsedSecs, { first, max, ramp } = WORLD_BOSS_RATE) {
  const progress = Math.max(0, Math.min(1, elapsedSecs / ramp));
  return first + (max - first) * progress;
}

// Integrate over one reporting interval in milliseconds since event start.
// The midpoint is the exact average for the linear part. Split off any time
// beyond the ramp so crossing its end is counted correctly.
export function worldBossPointLimit(fromMs, toMs, rate = WORLD_BOSS_RATE) {
  const start = Math.max(0, fromMs);
  if (toMs <= start) return 0;
  const rampMs = Math.max(0, Math.min(toMs, rate.ramp * 1000) - start);
  const flatMs = toMs - start - rampMs;
  const average = worldBossPointsPerSecond((start + rampMs / 2) / 1000, rate);
  return (rampMs * average + flatMs * rate.max) / 1000;
}

// Summing fractional reports can leave a whole point just below an integer.
// Keep full precision for damage and ranking, correct only the displayed total.
export function worldBossWholePoints(points) {
  return Math.floor(points + 1e-8);
}

export function cleanName(value, length = 16) {
  return typeof value === "string" ? value.replace(/[\u0000-\u001f\u007f<>]/g, "").trim().slice(0, length) : "";
}

// A status request says who asks ({kind, id}); a report adds a run, a sequence
// number and the points earned since the last accepted report. Null if invalid.
export function validWorldBossRequest(value) {
  if (!value || typeof value !== "object" || !WORLD_BOSS_KINDS.includes(value.kind) || !ID.test(value.id ?? "")) return null;
  const request = { kind: value.kind, id: value.id, name: cleanName(value.name), job: cleanName(value.job, 24) };
  if (value.run === undefined) return request;
  if (!RUN.test(value.run) || !Number.isSafeInteger(value.seq) || value.seq < 1 || value.seq > 1e6) return null;
  if (typeof value.points !== "number" || !Number.isFinite(value.points) || value.points < 0 || value.points > 1e6) return null;
  // Optional diagnostics from newer clients must never affect scoring.
  if (Number.isFinite(value.rawDamage) && value.rawDamage >= 0 && value.rawDamage <= Number.MAX_SAFE_INTEGER)
    request.rawDamage = value.rawDamage;
  if (!request.name) return null;
  if (value.eventId !== undefined) {
    if (typeof value.eventId !== "string" || !/^T?\d{12}$/.test(value.eventId)) return null;
    request.eventId = value.eventId;
  }
  const burrows = value.burrows ?? 0;
  if (!Number.isSafeInteger(burrows) || burrows < 0 || burrows > WORLD_BOSS_MAX_BURROWS) return null;
  return { ...request, run: value.run, seq: value.seq, points: value.points, burrows };
}

// How the next pool follows from a hunt: beaten sooner than 90% of goal minutes
// it grows, later than goal it shrinks. The dashboard can change all three.
export const WORLD_BOSS_TUNING = Object.freeze({ goal: 5, grow: .25, shrink: .2 });
// Measure real minutes from the event opening, independent of the hunt window.
export function nextWorldBossPool(pool, { result, minutes, share, players = 1, min = WORLD_BOSS_MIN_POOL, goal = WORLD_BOSS_TUNING.goal, grow = WORLD_BOSS_TUNING.grow, shrink = WORLD_BOSS_TUNING.shrink }) {
  let next = pool;
  if (result === "defeated") {
    if (minutes < goal * .9) next = pool * (1 + grow);
    else if (minutes <= goal) {
      // Keep the exact pool in between (by default 4:30 through 5:00), even for non-round starting HP.
      return Math.max(min, pool);
    } else {
      // Round up to a hundred so the reduction never exceeds shrink.
      next = Math.ceil(pool * (1 - shrink) / 100) * 100;
    }
  } else if (result === "escaped" && players > 0) next = pool * Math.max(1 - shrink, 1 - share);
  return Math.max(min, Math.round(next / 100) * 100);
}

// "always" starts a hunt every hour at startMinute. Explicit HH:MM lists use the given
// UTC offset. An empty interval still reports the next scheduled start.
export function worldBossWindow(at, { times = WORLD_BOSS_DEFAULT_TIMES, minutes = WORLD_BOSS_DEFAULT_MINUTES, offset = 480, startMinute = 0 } = {}) {
  if (times === "always") {
    const duration = minutes * 6e4;
    // Longer custom hunts retain their old cadence rather than overlapping.
    const interval = Math.max(36e5, duration);
    const first = startMinute * 6e4, start = first + Math.floor((at - first) / interval) * interval;
    // Preserve the service's UTC IDs so a restart can resume an open event.
    const window = startsAt => ({
      id: "T" + new Date(startsAt).toISOString().slice(0, 16).replace(/[-:T]/g, ""),
      startsAt, endsAt: startsAt + duration,
    });
    return { current: at < start + duration ? window(start) : null, next: window(start + interval) };
  }
  const day = 864e5, local = at + offset * 6e4, midnight = Math.floor(local / day) * day - offset * 6e4;
  const starts = [];
  for (const dayStart of [midnight - day, midnight, midnight + day]) for (const time of times) {
    const [h, m] = time.split(":").map(Number);
    starts.push(dayStart + (h * 60 + m) * 6e4);
  }
  starts.sort((a, b) => a - b);
  const current = starts.find(start => start <= at && at < start + minutes * 6e4) ?? null;
  const next = starts.find(start => start > at) ?? null;
  const id = start => new Date(start + offset * 6e4).toISOString().slice(0, 16).replace(/[-:T]/g, "");
  return {
    current: current === null ? null : { id: id(current), startsAt: current, endsAt: current + minutes * 6e4 },
    next: next === null ? null : { id: id(next), startsAt: next, endsAt: next + minutes * 6e4 },
  };
}
