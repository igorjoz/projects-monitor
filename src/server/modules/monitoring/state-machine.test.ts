import { describe, expect, it } from 'vitest';
import { CONFIRMATION_RECHECK_MS } from '../../../shared/constants.js';
import type { CheckResult } from './checker.js';
import { initialSmState, nextState, type SmState } from './state-machine.js';

const cfg = { failureThreshold: 2, checkIntervalMs: 60_000 };
const up = (t: number): CheckResult => ({
  checkedAt: t,
  outcome: 'up',
  httpStatus: 200,
  responseMs: 100,
  errorKind: null,
  errorDetail: null,
});
const slow = (t: number): CheckResult => ({ ...up(t), outcome: 'slow', responseMs: 3000 });
const fail = (t: number, status = 503): CheckResult => ({
  checkedAt: t,
  outcome: 'fail',
  httpStatus: status,
  responseMs: 50,
  errorKind: 'http_status',
  errorDetail: `HTTP ${status}`,
});

/** Runs a sequence of checks, applying incident ids like the service does. */
function run(checks: CheckResult[], start: SmState = initialSmState(), c = cfg) {
  let s = start;
  const effects = [];
  const statuses = [];
  let lastNext = 0;
  for (const ch of checks) {
    const r = nextState(s, ch, c);
    effects.push(...r.effects);
    s = { ...r.state };
    for (const e of r.effects) {
      if (e.type === 'openIncident') s.openIncidentId = 1;
      if (e.type === 'resolveIncident') s.openIncidentId = null;
    }
    statuses.push(s.status);
    lastNext = r.nextCheckAt;
  }
  return { state: s, effects, statuses, lastNext };
}

describe('nextState', () => {
  it('pending → operational on first success', () => {
    expect(run([up(0)]).statuses).toEqual(['operational']);
  });

  it('a blip followed by success creates no incident and never shows down', () => {
    const r = run([up(0), fail(60_000), up(80_000)]);
    expect(r.statuses).toEqual(['operational', 'operational', 'operational']);
    expect(r.effects).toEqual([]);
    expect(r.state.consecutiveFailures).toBe(0);
  });

  it('an unconfirmed failure schedules a confirmation re-check after 20 s', () => {
    const r = run([up(0), fail(60_000)]);
    expect(r.lastNext).toBe(60_000 + CONFIRMATION_RECHECK_MS);
  });

  it('confirms down at the threshold and back-dates the incident to the first failure', () => {
    const r = run([up(0), fail(60_000), fail(80_000)]);
    expect(r.statuses.at(-1)).toBe('down');
    expect(r.effects).toEqual([
      expect.objectContaining({
        type: 'openIncident',
        startedAt: 60_000,
        confirmedAt: 80_000,
        causeKind: 'http_status',
        causeHttpStatus: 503,
        failedCheckCount: 2,
      }),
    ]);
    expect(r.lastNext).toBe(80_000 + 60_000);
  });

  it('emits exactly one openIncident during a long outage, then resolves once', () => {
    const r = run([fail(0), fail(20_000), fail(80_000), fail(140_000), up(200_000), up(260_000)]);
    expect(r.effects.filter((e) => e.type === 'openIncident')).toHaveLength(1);
    expect(r.effects.filter((e) => e.type === 'updateIncident')).toHaveLength(2);
    expect(r.effects.filter((e) => e.type === 'resolveIncident')).toEqual([
      { type: 'resolveIncident', resolvedAt: 200_000 },
    ]);
    expect(r.statuses.at(-1)).toBe('operational');
  });

  it('threshold 1 opens an incident on the first failure', () => {
    const r = run([fail(0)], initialSmState(), { ...cfg, failureThreshold: 1 });
    expect(r.state.status).toBe('down');
  });

  it('two consecutive slow successes → degraded; a fast one → operational', () => {
    const r = run([up(0), slow(60_000), slow(120_000), slow(180_000), up(240_000)]);
    expect(r.statuses).toEqual(['operational', 'operational', 'degraded', 'degraded', 'operational']);
  });

  it('failures keep the pending status until confirmed', () => {
    const r = run([fail(0)]);
    expect(r.state.status).toBe('pending');
    expect(r.state.consecutiveFailures).toBe(1);
  });
});
