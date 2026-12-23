// Uptime and response-time math (ROADMAP §12.2). Pure functions over plain data.
import type { CheckOutcome, SegmentState } from '../../../shared/constants.js';
import { clip, type Interval, intersect, subtract, total, union } from './intervals.js';

export interface StatCheck {
  checkedAt: number;
  outcome: CheckOutcome;
  responseMs: number | null;
}

export interface WindowInput {
  /** All checks that may cover the window, ascending by time (include ~2 intervals before `from`). */
  checks: readonly StatCheck[];
  incidents: readonly Interval[];
  pauses: readonly Interval[];
  gaps: readonly Interval[];
  intervalMs: number;
  now: number;
}

export interface WindowStats {
  coveredMs: number;
  downMs: number;
  degradedMs: number;
  pausedMs: number;
  gapMs: number;
  checkCount: number;
  failCount: number;
  rtSamples: number[];
}

/** Coverage interval of each check: [t_i, min(t_{i+1}, t_i + 2 × interval, now)). */
export function coverageIntervals(input: WindowInput): { all: Interval[]; slow: Interval[] } {
  const cap = 2 * input.intervalMs;
  const all: Interval[] = [];
  const slow: Interval[] = [];
  const { checks } = input;
  for (let i = 0; i < checks.length; i++) {
    const c = checks[i]!;
    const next = checks[i + 1]?.checkedAt ?? Number.POSITIVE_INFINITY;
    const end = Math.min(next, c.checkedAt + cap, input.now);
    if (end <= c.checkedAt) continue;
    const iv: Interval = [c.checkedAt, end];
    all.push(iv);
    if (c.outcome === 'slow') slow.push(iv);
  }
  return { all, slow };
}

/** Precomputed unions, so many windows (buckets) can be evaluated cheaply. */
export interface Prepared {
  covered: Interval[];
  slow: Interval[];
  incidents: Interval[];
  pauses: Interval[];
  gaps: Interval[];
  /** pauses ∪ gaps */
  excluded: Interval[];
  checks: readonly StatCheck[];
}

export function prepare(input: WindowInput): Prepared {
  const cov = coverageIntervals(input);
  return {
    covered: union(cov.all),
    slow: union(cov.slow),
    incidents: union(input.incidents),
    pauses: union(input.pauses),
    gaps: union(input.gaps),
    excluded: union([...input.pauses, ...input.gaps]),
    checks: input.checks,
  };
}

export function windowStats(p: Prepared, from: number, to: number): WindowStats {
  const covered = subtract(clip(p.covered, from, to), p.excluded);
  const down = intersect(covered, clip(p.incidents, from, to));
  const degraded = subtract(intersect(covered, clip(p.slow, from, to)), down);
  const paused = clip(p.pauses, from, to);
  const gaps = subtract(clip(p.gaps, from, to), paused);
  const rtSamples: number[] = [];
  let checkCount = 0;
  let failCount = 0;
  for (const c of p.checks) {
    if (c.checkedAt < from || c.checkedAt >= to) continue;
    checkCount++;
    if (c.outcome === 'fail') failCount++;
    else if (c.responseMs !== null) rtSamples.push(c.responseMs);
  }
  return {
    coveredMs: total(covered),
    downMs: total(down),
    degradedMs: total(degraded),
    pausedMs: total(paused),
    gapMs: total(gaps),
    checkCount,
    failCount,
    rtSamples,
  };
}

/** Additive summary of a window; rollups store exactly this. */
export interface Aggregate {
  start: number;
  end: number;
  coveredMs: number;
  downMs: number;
  degradedMs: number;
  pausedMs: number;
  gapMs: number;
  checkCount: number;
  failCount: number;
  rtCount: number;
  rtSumMs: number;
  rtMinMs: number | null;
  rtMaxMs: number | null;
  rtP95Ms: number | null;
}

export function percentile(sorted: readonly number[], p: number): number | null {
  if (sorted.length === 0) return null;
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil(p * sorted.length) - 1));
  return sorted[idx]!;
}

export function aggregate(p: Prepared, from: number, to: number): Aggregate {
  const w = windowStats(p, from, to);
  const sorted = [...w.rtSamples].sort((a, b) => a - b);
  return {
    start: from,
    end: to,
    coveredMs: w.coveredMs,
    downMs: w.downMs,
    degradedMs: w.degradedMs,
    pausedMs: w.pausedMs,
    gapMs: w.gapMs,
    checkCount: w.checkCount,
    failCount: w.failCount,
    rtCount: sorted.length,
    rtSumMs: sorted.reduce((s, v) => s + v, 0),
    rtMinMs: sorted[0] ?? null,
    rtMaxMs: sorted[sorted.length - 1] ?? null,
    rtP95Ms: percentile(sorted, 0.95),
  };
}

/** Combines aggregates of consecutive windows. p95 becomes the max of the parts (an upper bound). */
export function combine(parts: readonly Aggregate[], start: number, end: number): Aggregate {
  const out: Aggregate = {
    start,
    end,
    coveredMs: 0,
    downMs: 0,
    degradedMs: 0,
    pausedMs: 0,
    gapMs: 0,
    checkCount: 0,
    failCount: 0,
    rtCount: 0,
    rtSumMs: 0,
    rtMinMs: null,
    rtMaxMs: null,
    rtP95Ms: null,
  };
  for (const a of parts) {
    out.coveredMs += a.coveredMs;
    out.downMs += a.downMs;
    out.degradedMs += a.degradedMs;
    out.pausedMs += a.pausedMs;
    out.gapMs += a.gapMs;
    out.checkCount += a.checkCount;
    out.failCount += a.failCount;
    out.rtCount += a.rtCount;
    out.rtSumMs += a.rtSumMs;
    if (a.rtMinMs !== null) out.rtMinMs = out.rtMinMs === null ? a.rtMinMs : Math.min(out.rtMinMs, a.rtMinMs);
    if (a.rtMaxMs !== null) out.rtMaxMs = out.rtMaxMs === null ? a.rtMaxMs : Math.max(out.rtMaxMs, a.rtMaxMs);
    if (a.rtP95Ms !== null) out.rtP95Ms = out.rtP95Ms === null ? a.rtP95Ms : Math.max(out.rtP95Ms, a.rtP95Ms);
  }
  return out;
}

/**
 * Minimum monitored time below which uptime is reported as "No data".
 * Absolute rather than a share of the window, so a project monitored for a few hours
 * still gets a 30-day figure; the coverage percentage tells how much data backs it.
 */
export const MIN_COVERED_MS_FOR_UPTIME = 5 * 60_000;

/** Uptime = (covered − down) / covered; null when coverage is negligible. Missing data is never "up". */
export function uptimeOf(a: Pick<Aggregate, 'start' | 'end' | 'coveredMs' | 'downMs'>): number | null {
  const len = a.end - a.start;
  const min = Math.min(MIN_COVERED_MS_FOR_UPTIME, len / 2);
  if (len <= 0 || a.coveredMs <= 0 || a.coveredMs < min) return null;
  return (a.coveredMs - a.downMs) / a.coveredMs;
}

/** Coverage = covered / (window − paused). */
export function coverageOf(a: Pick<Aggregate, 'start' | 'end' | 'coveredMs' | 'pausedMs'>): number {
  const denom = a.end - a.start - a.pausedMs;
  return denom > 0 ? Math.min(1, a.coveredMs / denom) : 0;
}

/**
 * Segment state. Down and degraded override; otherwise the largest share of the segment wins
 * among up (covered), paused, offline (system gap) and no data.
 */
export function segmentState(a: Aggregate): SegmentState {
  if (a.downMs > 0) return 'down';
  if (a.coveredMs > 0 && a.degradedMs >= 0.1 * a.coveredMs) return 'degraded';
  const len = a.end - a.start;
  const noData = Math.max(0, len - a.coveredMs - a.pausedMs - a.gapMs);
  const candidates: [SegmentState, number][] = [
    ['up', a.coveredMs],
    ['paused', a.pausedMs],
    ['offline', a.gapMs],
    ['no_data', noData],
  ];
  candidates.sort((x, y) => y[1] - x[1]);
  return candidates[0]![1] > 0 ? candidates[0]![0] : 'no_data';
}
