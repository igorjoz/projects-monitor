import { describe, expect, it } from 'vitest';
import { aggregate, coverageOf, prepare, type StatCheck, segmentState, uptimeOf } from './stats.js';

const MIN = 60_000;
const HOUR = 60 * MIN;

function every(from: number, to: number, outcome: StatCheck['outcome'] = 'up', ms = 100): StatCheck[] {
  const out: StatCheck[] = [];
  for (let t = from; t < to; t += MIN)
    out.push({ checkedAt: t, outcome, responseMs: outcome === 'fail' ? null : ms });
  return out;
}

const base = { incidents: [], pauses: [], gaps: [], intervalMs: MIN };

describe('uptime math', () => {
  it('full coverage, no incidents → 100%', () => {
    const p = prepare({ ...base, checks: every(0, HOUR + MIN), now: 2 * HOUR });
    const a = aggregate(p, 0, HOUR);
    expect(a.coveredMs).toBe(HOUR);
    expect(uptimeOf(a)).toBe(1);
    expect(coverageOf(a)).toBe(1);
  });

  it('no checks → null uptime (never 100%) and zero coverage', () => {
    const a = aggregate(prepare({ ...base, checks: [], now: HOUR }), 0, HOUR);
    expect(uptimeOf(a)).toBeNull();
    expect(coverageOf(a)).toBe(0);
    expect(segmentState(a)).toBe('no_data');
  });

  it('a check covers at most two intervals: gaps in data are not counted as up', () => {
    // Checks only in the first 10 minutes; the rest of the hour has no data.
    const p = prepare({ ...base, checks: every(0, 10 * MIN), now: 2 * HOUR });
    const a = aggregate(p, 0, HOUR);
    expect(a.coveredMs).toBe(11 * MIN); // last check covers 2 intervals, capped by nothing else → 9 + 2
    expect(uptimeOf(a)).toBe(1);
    expect(coverageOf(a)).toBeCloseTo(11 / 60, 5);
    expect(segmentState(a)).toBe('no_data');
  });

  it('confirmed incident time counts as down; unconfirmed failures do not', () => {
    const checks = [
      ...every(0, 10 * MIN),
      ...every(10 * MIN, 20 * MIN, 'fail'),
      ...every(20 * MIN, HOUR + MIN),
    ];
    // Only 10..20 min is a confirmed incident; a single unconfirmed failure at 40 min is ignored.
    checks[40] = { checkedAt: 40 * MIN, outcome: 'fail', responseMs: null };
    const p = prepare({ ...base, checks, incidents: [[10 * MIN, 20 * MIN]], now: 2 * HOUR });
    const a = aggregate(p, 0, HOUR);
    expect(a.downMs).toBe(10 * MIN);
    expect(uptimeOf(a)).toBeCloseTo(50 / 60, 6);
    expect(segmentState(a)).toBe('down');
    expect(a.failCount).toBe(11);
  });

  it('paused time is excluded from coverage and from the coverage denominator', () => {
    const checks = [...every(0, 30 * MIN)];
    const p = prepare({ ...base, checks, pauses: [[30 * MIN, HOUR]], now: 2 * HOUR });
    const a = aggregate(p, 0, HOUR);
    expect(a.coveredMs).toBe(30 * MIN);
    expect(a.pausedMs).toBe(30 * MIN);
    expect(coverageOf(a)).toBe(1);
    expect(uptimeOf(a)).toBe(1);
  });

  it('an incident overlapping a system gap counts the gap as unknown, not down', () => {
    const checks = [...every(0, 10 * MIN, 'fail'), ...every(40 * MIN, HOUR + MIN)];
    const p = prepare({
      ...base,
      checks,
      incidents: [[0, 40 * MIN]],
      gaps: [[10 * MIN, 40 * MIN]],
      now: 2 * HOUR,
    });
    const a = aggregate(p, 0, HOUR);
    expect(a.downMs).toBe(10 * MIN);
    expect(a.gapMs).toBe(30 * MIN);
    expect(a.coveredMs).toBe(30 * MIN);
  });

  it('open incidents extend to now but are intersected with coverage', () => {
    const checks = every(0, 30 * MIN, 'fail');
    const p = prepare({ ...base, checks, incidents: [[0, 45 * MIN]], now: 45 * MIN });
    const a = aggregate(p, 0, 45 * MIN);
    // Coverage ends 2 intervals after the last check (31 min), so down = 31 min.
    expect(a.downMs).toBe(31 * MIN);
    expect(uptimeOf(a)).toBe(0);
  });

  it('degraded = slow coverage outside downtime; ≥10% of covered → degraded segment', () => {
    const checks = [...every(0, 50 * MIN), ...every(50 * MIN, HOUR + MIN, 'slow', 3000)];
    const a = aggregate(prepare({ ...base, checks, now: 2 * HOUR }), 0, HOUR);
    expect(a.degradedMs).toBe(10 * MIN);
    expect(segmentState(a)).toBe('degraded');
    expect(uptimeOf(a)).toBe(1);
  });

  it('response-time stats exclude failed checks', () => {
    const checks: StatCheck[] = [
      { checkedAt: 0, outcome: 'up', responseMs: 100 },
      { checkedAt: MIN, outcome: 'fail', responseMs: 9 },
      { checkedAt: 2 * MIN, outcome: 'slow', responseMs: 2000 },
      { checkedAt: 3 * MIN, outcome: 'up', responseMs: 300 },
    ];
    const a = aggregate(prepare({ ...base, checks, now: HOUR }), 0, HOUR);
    expect(a.rtCount).toBe(3);
    expect(a.rtMinMs).toBe(100);
    expect(a.rtMaxMs).toBe(2000);
    expect(a.rtSumMs).toBe(2400);
    expect(a.rtP95Ms).toBe(2000);
  });

  it('segment state: paused and monitor offline', () => {
    const paused = aggregate(prepare({ ...base, checks: [], pauses: [[0, HOUR]], now: HOUR }), 0, HOUR);
    expect(segmentState(paused)).toBe('paused');
    const offline = aggregate(prepare({ ...base, checks: [], gaps: [[0, HOUR]], now: HOUR }), 0, HOUR);
    expect(segmentState(offline)).toBe('offline');
  });
});
