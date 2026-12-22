import { createHash } from "node:crypto";
import { mkdirSync, renameSync, writeFileSync } from "node:fs";

// Keep one counter set per event player. A returning run can bind with a
// zero-point report, which is not a damage sample.
export function recordContribution(player, { points, rawDamage, limit, accepted, pooled }) {
  if (!(points > 0)) return;
  const stats = player.contribution ??= {
    rawDamage: 0, rawPoints: 0, acceptedPoints: 0, pooledPoints: 0,
    reports: 0, capHits: 0, clippedReports: 0,
  };
  // Older clients send only normalized points. Missing HP is not zero HP.
  if (rawDamage == null) stats.rawDamage = null;
  else if (stats.rawDamage !== null) stats.rawDamage += rawDamage;
  stats.rawPoints += points;
  stats.acceptedPoints += accepted;
  stats.pooledPoints += pooled;
  stats.reports++;
  if (points >= limit) stats.capHits++;
  if (points > accepted) stats.clippedReports++;
}

export function mergeContributions(into, from) {
  if (!from.contribution) return;
  if (!into.contribution) {
    into.contribution = from.contribution;
    return;
  }
  const a = into.contribution, b = from.contribution;
  for (const field of ["rawPoints", "acceptedPoints", "pooledPoints", "reports", "capHits", "clippedReports"])
    a[field] += b[field];
  a.rawDamage = a.rawDamage == null || b.rawDamage == null ? null : a.rawDamage + b.rawDamage;
}

const percent = (part, total) => total ? Number((100 * part / total).toFixed(4)) : 0;

// One private JSON line per player at settlement. Never include the keys used
// for submitting reports or claiming rewards. Rank can be null for a player
// whose entire contribution was clipped.
export function logContributions(event, ranked, file, log, mode = "dungeon") {
  const ranks = new Map(ranked.map((player, i) => [player, i + 1]));
  const lines = [];
  for (const player of event.players.values()) {
    const stats = player.contribution;
    if (!stats) continue;
    const clippedPoints = stats.rawPoints - stats.acceptedPoints;
    const line = JSON.stringify({
      type: "world_boss_contribution", mode, eventId: event.id, startsAt: event.startsAt,
      endedAt: event.endedAt, result: event.result, rank: ranks.get(player) ?? null,
      playerRef: createHash("sha256").update(player.key).digest("hex").slice(0, 16),
      name: player.name, job: player.job,
      ...stats, clippedPoints, clippedPercent: percent(clippedPoints, stats.rawPoints),
      capHitPercent: percent(stats.capHits, stats.reports),
      // An older snapshot may predate the counters. Only report observed batches.
      partial: stats.acceptedPoints !== player.points,
    });
    log(line);
    if (file) lines.push(line);
  }
  if (!lines.length) return;
  // The live snapshot is overwritten at the next opening. Keep complete hunts
  // separately on the same private volume across container replacements.
  const dir = file + ".contributions";
  const path = `${dir}/${event.startsAt}.jsonl`;
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  writeFileSync(path + ".tmp", lines.join("\n") + "\n", { mode: 0o600, flush: true });
  renameSync(path + ".tmp", path);
}
