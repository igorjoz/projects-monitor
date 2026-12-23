// Hourly rollups (ROADMAP §12.3). Idempotent; catches up after downtime within raw retention.
import { gte, sql } from 'drizzle-orm';
import type { Db } from '../../db/client.js';
import { checkRollupsHourly, checks, monitorState, projects } from '../../db/schema.js';
import { DAY, floorToHour, HOUR } from '../../lib/time.js';
import { aggregate } from './stats.js';
import { lastRolledHour, loadPrepared, type StatsProject } from './stats-repo.js';

export const RAW_RETENTION_MS = 30 * DAY;
const CHUNK_HOURS = 48;

/** Projects worth rolling up: monitored now, or with raw checks still in retention. */
function rollupCandidates(db: Db, now: number) {
  const since = now - RAW_RETENTION_MS;
  return db
    .select({
      id: projects.id,
      checkIntervalS: projects.checkIntervalS,
      degradedThresholdMs: projects.degradedThresholdMs,
      createdAt: projects.createdAt,
    })
    .from(projects)
    .where(
      sql`exists (select 1 from ${monitorState} where ${monitorState.projectId} = ${projects.id})
        or exists (select 1 from ${checks} where ${checks.projectId} = ${projects.id} and ${checks.checkedAt} >= ${since})`,
    )
    .all();
}

export function rollupHours(db: Db, p: StatsProject, from: number, to: number, now: number): number {
  let written = 0;
  for (let chunk = from; chunk < to; chunk += CHUNK_HOURS * HOUR) {
    const chunkEnd = Math.min(chunk + CHUNK_HOURS * HOUR, to);
    const prepared = loadPrepared(db, p, chunk, chunkEnd, now);
    db.transaction((tx) => {
      for (let h = chunk; h < chunkEnd; h += HOUR) {
        const a = aggregate(prepared, h, h + HOUR);
        const values = {
          projectId: p.id,
          hourStart: h,
          coveredMs: a.coveredMs,
          downMs: a.downMs,
          degradedMs: a.degradedMs,
          pausedMs: a.pausedMs,
          gapMs: a.gapMs,
          checkCount: a.checkCount,
          failCount: a.failCount,
          rtCount: a.rtCount,
          rtSumMs: a.rtSumMs,
          rtMinMs: a.rtMinMs,
          rtMaxMs: a.rtMaxMs,
          rtP95Ms: a.rtP95Ms,
        };
        tx.insert(checkRollupsHourly)
          .values(values)
          .onConflictDoUpdate({
            target: [checkRollupsHourly.projectId, checkRollupsHourly.hourStart],
            set: values,
          })
          .run();
        written++;
      }
    });
  }
  return written;
}

/** Rolls up every completed hour that has no rollup yet. */
export function runRollups(db: Db, now: number): number {
  const end = floorToHour(now); // exclusive: only completed hours
  const earliest = floorToHour(now - RAW_RETENTION_MS);
  let written = 0;
  for (const p of rollupCandidates(db, now)) {
    const last = lastRolledHour(db, p.id);
    const start = Math.max(last !== null ? last + HOUR : floorToHour(p.createdAt), earliest);
    if (start < end) written += rollupHours(db, p, start, end, now);
  }
  return written;
}

/** Recomputes rollups for the last `days` days (CLI `rollups:rebuild`). */
export function rebuildRollups(db: Db, now: number, days: number): number {
  const end = floorToHour(now);
  const start = Math.max(floorToHour(now - days * DAY), floorToHour(now - RAW_RETENTION_MS));
  db.delete(checkRollupsHourly).where(gte(checkRollupsHourly.hourStart, start)).run();
  let written = 0;
  for (const p of rollupCandidates(db, now)) {
    const from = Math.max(start, floorToHour(p.createdAt));
    if (from < end) written += rollupHours(db, p, from, end, now);
  }
  return written;
}
