// Loads monitoring data for stats and builds the range responses (ROADMAP §12.5).
import { and, asc, eq, gt, gte, isNull, lt, max, min, or } from 'drizzle-orm';
import { RANGE_CONFIG, type Range } from '../../../shared/constants.js';
import type { ResponseSeriesDto, UptimeDto } from '../../../shared/types.js';
import type { Db } from '../../db/client.js';
import {
  checkRollupsHourly,
  checks,
  incidents,
  monitorPauses,
  monitorState,
  systemGaps,
} from '../../db/schema.js';
import { DAY, floorTo, floorToHour, HOUR } from '../../lib/time.js';
import type { Interval } from './intervals.js';
import {
  type Aggregate,
  aggregate,
  combine,
  coverageOf,
  type Prepared,
  prepare,
  segmentState,
  uptimeOf,
} from './stats.js';

export interface StatsProject {
  id: number;
  checkIntervalS: number;
  degradedThresholdMs: number;
}

/** Loads everything needed to evaluate any window inside [from, to). */
export function loadPrepared(db: Db, p: StatsProject, from: number, to: number, now: number): Prepared {
  const intervalMs = p.checkIntervalS * 1000;
  const rows = db
    .select({ checkedAt: checks.checkedAt, outcome: checks.outcome, responseMs: checks.responseMs })
    .from(checks)
    .where(
      and(eq(checks.projectId, p.id), gte(checks.checkedAt, from - 2 * intervalMs), lt(checks.checkedAt, to)),
    )
    .orderBy(asc(checks.checkedAt))
    .all();
  // The first check after the window caps the coverage of the last one inside it.
  const after = db
    .select({ checkedAt: checks.checkedAt, outcome: checks.outcome, responseMs: checks.responseMs })
    .from(checks)
    .where(and(eq(checks.projectId, p.id), gte(checks.checkedAt, to)))
    .orderBy(asc(checks.checkedAt))
    .limit(1)
    .get();
  if (after) rows.push(after);

  const inc = db
    .select({ s: incidents.startedAt, e: incidents.resolvedAt })
    .from(incidents)
    .where(
      and(
        eq(incidents.projectId, p.id),
        lt(incidents.startedAt, to),
        or(isNull(incidents.resolvedAt), gt(incidents.resolvedAt, from)),
      ),
    )
    .all()
    .map((r): Interval => [r.s, r.e ?? now]);
  const pauses = db
    .select({ s: monitorPauses.startedAt, e: monitorPauses.endedAt })
    .from(monitorPauses)
    .where(
      and(
        eq(monitorPauses.projectId, p.id),
        lt(monitorPauses.startedAt, to),
        or(isNull(monitorPauses.endedAt), gt(monitorPauses.endedAt, from)),
      ),
    )
    .all()
    .map((r): Interval => [r.s, r.e ?? now]);
  const gaps = db
    .select({ s: systemGaps.startedAt, e: systemGaps.endedAt })
    .from(systemGaps)
    .where(and(lt(systemGaps.startedAt, to), gt(systemGaps.endedAt, from)))
    .all()
    .map((r): Interval => [r.s, r.e]);

  return prepare({ checks: rows, incidents: inc, pauses, gaps, intervalMs, now });
}

const fromRollup = (r: typeof checkRollupsHourly.$inferSelect): Aggregate => ({
  start: r.hourStart,
  end: r.hourStart + HOUR,
  coveredMs: r.coveredMs,
  downMs: r.downMs,
  degradedMs: r.degradedMs,
  pausedMs: r.pausedMs,
  gapMs: r.gapMs,
  checkCount: r.checkCount,
  failCount: r.failCount,
  rtCount: r.rtCount,
  rtSumMs: r.rtSumMs,
  rtMinMs: r.rtMinMs,
  rtMaxMs: r.rtMaxMs,
  rtP95Ms: r.rtP95Ms,
});

/**
 * Hourly aggregates for [from, to) where `from` is hour-aligned.
 * Completed hours come from rollups when available; anything else is computed from raw checks.
 * The last hour is clipped to `to`.
 */
export function hourlyAggregates(
  db: Db,
  p: StatsProject,
  from: number,
  to: number,
  now: number,
): Aggregate[] {
  const currentHour = floorToHour(now);
  const rollups = new Map(
    db
      .select()
      .from(checkRollupsHourly)
      .where(
        and(
          eq(checkRollupsHourly.projectId, p.id),
          gte(checkRollupsHourly.hourStart, from),
          lt(checkRollupsHourly.hourStart, to),
        ),
      )
      .all()
      .map((r) => [r.hourStart, r]),
  );
  const hours: number[] = [];
  for (let h = from; h < to; h += HOUR) hours.push(h);
  const missing = hours.filter((h) => h >= currentHour || !rollups.has(h));
  let prepared: Prepared | null = null;
  if (missing.length) {
    prepared = loadPrepared(db, p, missing[0]!, Math.min(missing[missing.length - 1]! + HOUR, to), now);
  }
  return hours.map((h) => {
    const r = rollups.get(h);
    if (r && h < currentHour) return fromRollup(r);
    return aggregate(prepared!, h, Math.min(h + HOUR, to));
  });
}

interface Bucketed {
  buckets: Aggregate[];
  overall: Aggregate;
}

/** Buckets for a range ending at `now` (DESIGN §7.7): 48×30 min, 56×3 h or 30×1 day. */
export function bucketsForRange(db: Db, p: StatsProject, range: Range, now: number): Bucketed {
  const cfg = RANGE_CONFIG[range];
  const seg = cfg.segmentMs;
  const start = floorTo(now, seg) - (cfg.segments - 1) * seg;
  const buckets: Aggregate[] = [];
  if (range === '24h') {
    const prepared = loadPrepared(db, p, start, now, now);
    for (let s = start; s < now; s += seg) buckets.push(aggregate(prepared, s, Math.min(s + seg, now)));
  } else {
    const hours = hourlyAggregates(db, p, start, now, now);
    for (let s = start; s < now; s += seg) {
      const e = Math.min(s + seg, now);
      buckets.push(
        combine(
          hours.filter((h) => h.start >= s && h.start < e),
          s,
          e,
        ),
      );
    }
  }
  return { buckets, overall: combine(buckets, start, now) };
}

/** Earliest monitoring data kept for a project (raw check or hourly rollup), or null if none. */
export function monitoredSince(db: Db, projectId: number): number | null {
  const c = db
    .select({ t: min(checks.checkedAt) })
    .from(checks)
    .where(eq(checks.projectId, projectId))
    .get()?.t;
  const r = db
    .select({ t: min(checkRollupsHourly.hourStart) })
    .from(checkRollupsHourly)
    .where(eq(checkRollupsHourly.projectId, projectId))
    .get()?.t;
  // Prefer the exact first check; an hour-aligned rollup only wins once older raw checks are purged.
  if (typeof c === 'number') return typeof r === 'number' && r < floorToHour(c) ? r : c;
  return typeof r === 'number' ? r : null;
}

export function uptimeForRange(db: Db, p: StatsProject, range: Range, now: number): UptimeDto {
  const { buckets, overall: full } = bucketsForRange(db, p, range, now);
  // Monitoring younger than the range: the headline figure covers [first check, now) instead,
  // so coverage isn't diluted by time before the project was monitored (ROADMAP §12.2).
  const first = monitoredSince(db, p.id);
  const since = first !== null && first > full.start && first < now ? first : null;
  // Pauses and gaps entirely before the first check don't belong to the monitored period.
  const overall =
    since === null
      ? full
      : combine(
          buckets.filter((b) => b.end > since),
          since,
          now,
        );
  return {
    range,
    since,
    percent: uptimeOf(overall),
    coverage: coverageOf(overall),
    coveredMs: overall.coveredMs,
    downMs: overall.downMs,
    degradedMs: overall.degradedMs,
    pausedMs: overall.pausedMs,
    gapMs: overall.gapMs,
    segments: buckets.map((b) => ({
      start: b.start,
      end: b.end,
      state: segmentState(b),
      uptime: uptimeOf(b),
      downMs: b.downMs,
      coverage: coverageOf(b),
    })),
  };
}

export function responseSeriesForRange(
  db: Db,
  p: StatsProject,
  range: Range,
  now: number,
): ResponseSeriesDto {
  const { buckets, overall } = bucketsForRange(db, p, range, now);
  const last = db
    .select({ ms: monitorState.lastResponseMs })
    .from(monitorState)
    .where(eq(monitorState.projectId, p.id))
    .get();
  const avg = (a: Aggregate) => (a.rtCount > 0 ? Math.round(a.rtSumMs / a.rtCount) : null);
  return {
    range,
    thresholdMs: p.degradedThresholdMs,
    summary: {
      lastMs: last?.ms ?? null,
      avgMs: avg(overall),
      minMs: overall.rtMinMs,
      maxMs: overall.rtMaxMs,
    },
    points: buckets.map((b) => ({
      t: b.start,
      end: b.end,
      avgMs: avg(b),
      minMs: b.rtMinMs,
      maxMs: b.rtMaxMs,
      p95Ms: b.rtP95Ms,
      failCount: b.failCount,
      hasDowntime: b.downMs > 0,
    })),
  };
}

/** Uptime over the last 7 days from hourly data, for lists (cheap: rollups). */
export function uptime7d(db: Db, p: StatsProject, now: number): number | null {
  const from = floorToHour(now - 7 * DAY);
  const hours = hourlyAggregates(db, p, from, now, now);
  return uptimeOf(combine(hours, from, now));
}

export function lastRolledHour(db: Db, projectId: number): number | null {
  return (
    db
      .select({ h: max(checkRollupsHourly.hourStart) })
      .from(checkRollupsHourly)
      .where(eq(checkRollupsHourly.projectId, projectId))
      .get()?.h ?? null
  );
}
