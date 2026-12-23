import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { eq } from 'drizzle-orm';
import { afterEach, describe, expect, it } from 'vitest';
import type { CheckOutcome } from '../../../shared/constants.js';
import {
  checkRollupsHourly,
  checks,
  incidents,
  monitorState,
  notifications,
  systemGaps,
} from '../../db/schema.js';
import { KV, setKv } from '../../lib/kv.js';
import { HOUR, MINUTE } from '../../lib/time.js';
import { adminHarness, createHarness, login } from '../../test/harness.js';
import type { CheckResult } from './checker.js';
import { rebuildRollups, runRollups } from './rollup.js';
import { uptimeForRange } from './stats-repo.js';

type H = Awaited<ReturnType<typeof adminHarness>>;
let h: H | undefined;
const cleanups: (() => Promise<void> | void)[] = [];
afterEach(async () => {
  await h?.close();
  h = undefined;
  for (const c of cleanups.splice(0)) await c();
});

/** A scripted checker: the next outcome is taken from `script`, defaulting to `up`. */
function scripted() {
  const script: (CheckOutcome | { outcome: CheckOutcome; ms: number; status?: number })[] = [];
  let calls = 0;
  let active = 0;
  let peak = 0;
  let delayMs = 0;
  const check = async (_url: string, startedAt: number): Promise<CheckResult> => {
    calls++;
    active++;
    peak = Math.max(peak, active);
    if (delayMs) await new Promise((r) => setTimeout(r, delayMs));
    active--;
    const next = script.shift() ?? 'up';
    const o = typeof next === 'string' ? { outcome: next, ms: next === 'slow' ? 3000 : 120 } : next;
    if (o.outcome === 'fail') {
      const status = 'status' in o && o.status ? o.status : 503;
      return {
        checkedAt: startedAt,
        outcome: 'fail',
        httpStatus: status,
        responseMs: 40,
        errorKind: 'http_status',
        errorDetail: `HTTP ${status}`,
      };
    }
    return {
      checkedAt: startedAt,
      outcome: o.outcome,
      httpStatus: 200,
      responseMs: o.ms,
      errorKind: null,
      errorDetail: null,
    };
  };
  return {
    check,
    script,
    get calls() {
      return calls;
    },
    get peak() {
      return peak;
    },
    setDelay(ms: number) {
      delayMs = ms;
    },
  };
}

async function api(method: string, url: string, payload?: unknown) {
  const res = await h!.app.inject({
    method: method as 'GET',
    url,
    headers: h!.auth.headers,
    payload: payload as object,
  });
  return { status: res.statusCode, body: res.body ? res.json() : null };
}

async function tick() {
  await h!.ctx.monitor.tick().done;
}

/** Advances the clock to the project's next check and runs a tick. */
async function step(projectId: number) {
  const s = h!.ctx.db.select().from(monitorState).where(eq(monitorState.projectId, projectId)).get()!;
  if (s.nextCheckAt !== null) h!.clock.set(Math.max(h!.clock.now(), s.nextCheckAt));
  await tick();
}

async function project(url = 'https://app.example/') {
  return (await api('POST', '/api/admin/projects', { appUrl: url, nameOverride: 'Globemory' })).body as {
    id: number;
  };
}

describe('monitoring engine', () => {
  it('checks due projects and records the result', async () => {
    const c = scripted();
    h = await adminHarness({ check: c.check });
    const p = await project();
    await tick();
    const rows = h.ctx.db.select().from(checks).all();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ outcome: 'up', httpStatus: 200, responseMs: 120, isManual: false });
    const s = h.ctx.db.select().from(monitorState).where(eq(monitorState.projectId, p.id)).get()!;
    expect(s.status).toBe('operational');
    expect(s.nextCheckAt).toBe(h.clock.now() + 60_000);
    // Not due yet → nothing happens.
    await tick();
    expect(c.calls).toBe(1);
  });

  it('a blip does not open an incident; two failures confirm down ~20 s after the first', async () => {
    const c = scripted();
    h = await adminHarness({ check: c.check });
    const p = await project();
    c.script.push('up', 'fail', 'up');
    await step(p.id);
    await step(p.id);
    const firstFailAt = h.clock.now();
    await step(p.id);
    expect(h.clock.now() - firstFailAt).toBe(20_000);
    expect(h.ctx.db.select().from(incidents).all()).toHaveLength(0);

    c.script.push('fail', 'fail');
    await step(p.id);
    const failAt = h.clock.now();
    await step(p.id);
    const [inc] = h.ctx.db.select().from(incidents).all();
    expect(inc).toMatchObject({
      startedAt: failAt,
      confirmedAt: failAt + 20_000,
      causeKind: 'http_status',
      resolvedAt: null,
    });
    const state = h.ctx.db.select().from(monitorState).get()!;
    expect(state).toMatchObject({ status: 'down', openIncidentId: inc!.id });
    expect(h.ctx.db.select().from(notifications).all()).toMatchObject([{ event: 'down', status: 'pending' }]);
  });

  it('sends exactly one down and one recovered email with the duration', async () => {
    const c = scripted();
    h = await adminHarness({ check: c.check });
    const p = await project();
    c.script.push('fail', 'fail', 'fail', 'fail');
    for (let i = 0; i < 4; i++) await step(p.id);
    await h.ctx.outbox.processDue();
    await h.ctx.outbox.processDue();
    expect(h.mailer.sent).toHaveLength(1);
    expect(h.mailer.sent[0]!.subject).toBe('[DOWN] Globemory — HTTP 503');
    expect(h.mailer.sent[0]!.text).toContain('URL: https://app.example/');
    expect(h.mailer.sent[0]!.text).toContain('Event: DOWN');
    c.script.push('up');
    await step(p.id);
    await h.ctx.outbox.processDue();
    expect(h.mailer.sent).toHaveLength(2);
    // Failures at 0, 20, 80, 140 s; recovery at 200 s.
    expect(h.mailer.sent[1]!.subject).toBe('[RECOVERED] Globemory — down for 3m 20s');
    expect(h.mailer.sent[1]!.text).toContain('Duration: 3m 20s');
    const [inc] = h.ctx.db.select().from(incidents).all();
    expect(inc!.resolvedAt).not.toBeNull();
    expect(h.ctx.db.select().from(monitorState).get()!.status).toBe('operational');
  });

  it('a restart between confirmation and sending causes no duplicates', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pm-restart-'));
    cleanups.push(() => fs.rmSync(dir, { recursive: true, force: true }));
    const dbFile = path.join(dir, 'monitor.db');
    const c = scripted();
    h = await adminHarness({ check: c.check, dbFile });
    const p = await project();
    c.script.push('fail', 'fail');
    await step(p.id);
    await step(p.id);
    const now = h.clock.now();
    await h.close();

    // "Restart": a new process on the same database file (the admin already exists).
    const h2 = await createHarness({ check: c.check, dbFile });
    h = { ...h2, auth: await login(h2) };
    h.clock.set(now + 5_000);
    h.ctx.monitor.recoverOnStartup(() => 0);
    c.script.push('fail');
    await tick();
    await h.ctx.outbox.processDue();
    await h.ctx.outbox.processDue();
    expect(h.ctx.db.select().from(incidents).all()).toHaveLength(1);
    expect(h.ctx.db.select().from(notifications).all()).toHaveLength(1);
    expect(h.mailer.sent).toHaveLength(1);
  });

  it('never runs the same project twice concurrently and respects the semaphore', async () => {
    const c = scripted();
    c.setDelay(30);
    h = await adminHarness({ check: c.check, env: { MONITOR_CONCURRENCY: '3' } });
    for (let i = 0; i < 8; i++) await project(`https://app${i}.example/`);
    const first = h.ctx.monitor.tick();
    const second = h.ctx.monitor.tick(); // overlapping tick: everything is in flight
    expect(first.launched).toBe(8);
    expect(second.launched).toBe(0);
    await first.done;
    expect(c.calls).toBe(8);
    expect(c.peak).toBe(3);
  });

  it('manual checks join an in-flight check and are throttled', async () => {
    const c = scripted();
    c.setDelay(20);
    h = await adminHarness({ check: c.check });
    const p = await project();
    const [a, b] = await Promise.all([
      api('POST', `/api/admin/projects/${p.id}/check`),
      api('POST', `/api/admin/projects/${p.id}/check`),
    ]);
    expect(a.status).toBe(200);
    expect(b.status).toBe(200);
    expect(c.calls).toBe(1);
    expect(a.body.check).toMatchObject({ outcome: 'up', isManual: true });
    expect((await api('POST', `/api/admin/projects/${p.id}/check`)).status).toBe(429);
    h.clock.advance(10_001);
    expect((await api('POST', `/api/admin/projects/${p.id}/check`)).status).toBe(200);
  });

  it('pause closes the open incident without a recovery email; resume restarts as pending', async () => {
    const c = scripted();
    h = await adminHarness({ check: c.check });
    const p = await project();
    c.script.push('fail', 'fail');
    await step(p.id);
    await step(p.id);
    const paused = await api('POST', `/api/admin/projects/${p.id}/monitoring/pause`);
    expect(paused.body.monitor.status).toBe('paused');
    const [inc] = h.ctx.db.select().from(incidents).all();
    expect(inc).toMatchObject({ closedByPause: true });
    expect(inc!.resolvedAt).toBe(h.clock.now());
    const notes = h.ctx.db.select().from(notifications).all();
    expect(notes.find((n) => n.event === 'recovered')?.status).toBe('cancelled');
    const before = c.calls;
    h.clock.advance(10 * MINUTE);
    await tick();
    expect(c.calls).toBe(before);
    expect((await api('POST', `/api/admin/projects/${p.id}/check`)).status).toBe(409);
    const resumed = await api('POST', `/api/admin/projects/${p.id}/monitoring/resume`);
    expect(['pending', 'operational']).toContain(resumed.body.monitor.status);
  });

  it('a URL change while a check is running discards the stale result', async () => {
    const c = scripted();
    c.setDelay(30);
    h = await adminHarness({ check: c.check });
    const p = await project();
    const run = h.ctx.monitor.tick();
    await api('PATCH', `/api/admin/projects/${p.id}`, { appUrl: 'https://new.example/' });
    await run.done;
    expect(h.ctx.db.select().from(checks).all()).toHaveLength(0);
    expect(h.ctx.db.select().from(monitorState).get()!.status).toBe('pending');
  });

  it('records a system gap at startup when ticks stopped', async () => {
    h = await adminHarness({ check: scripted().check });
    await project();
    setKv(h.ctx.db, KV.lastTickAt, h.clock.now() - 10 * MINUTE, h.clock.now());
    const gap = h.ctx.monitor.recoverOnStartup(() => 0.5);
    expect(gap).toEqual({ startedAt: h.clock.now() - 10 * MINUTE, endedAt: h.clock.now() });
    expect(h.ctx.db.select().from(systemGaps).all()).toHaveLength(1);
    expect(h.ctx.db.select().from(monitorState).get()!.nextCheckAt).toBe(h.clock.now() + 15_000);
    // A short gap is not recorded.
    setKv(h.ctx.db, KV.lastTickAt, h.clock.now() - 60_000, h.clock.now());
    expect(h.ctx.monitor.recoverOnStartup()).toBeNull();
  });
});

describe('notifications outbox', () => {
  it('retries with backoff, then fails after 6 attempts and can be retried', async () => {
    const c = scripted();
    h = await adminHarness({ check: c.check });
    const p = await project();
    c.script.push('fail', 'fail');
    await step(p.id);
    await step(p.id);
    h.mailer.failWith = Object.assign(new Error('Invalid login: 535 auth failed for password=hunter2'), {
      code: 'EAUTH',
      responseCode: 535,
    });
    const delays: number[] = [];
    for (let i = 0; i < 6; i++) {
      await h.ctx.outbox.processDue();
      const n = h.ctx.db.select().from(notifications).get()!;
      delays.push(n.nextAttemptAt - h.clock.now());
      h.clock.set(n.nextAttemptAt);
    }
    expect(delays.slice(0, 5).map((d) => d / MINUTE)).toEqual([1, 5, 15, 60, 240]);
    const failed = h.ctx.db.select().from(notifications).get()!;
    expect(failed).toMatchObject({ status: 'failed', attempts: 6 });
    expect(failed.lastError).toContain('EAUTH');
    expect(failed.lastError).not.toContain('hunter2');
    const incidentsRes = await api('GET', '/api/admin/incidents?status=active');
    expect(incidentsRes.body.items[0].notifications.down).toMatchObject({ status: 'failed', attempts: 6 });
    h.mailer.failWith = null;
    expect((await api('POST', `/api/admin/notifications/${failed.id}/retry`)).status).toBe(202);
    await h.ctx.outbox.processDue();
    expect(h.mailer.sent).toHaveLength(1);
  });

  it('cancels a pending down email when the incident recovers first', async () => {
    const c = scripted();
    h = await adminHarness({ check: c.check });
    const p = await project();
    c.script.push('fail', 'fail', 'up');
    await step(p.id);
    await step(p.id);
    await step(p.id);
    await h.ctx.outbox.processDue();
    expect(h.mailer.sent).toHaveLength(1);
    expect(h.mailer.sent[0]!.subject).toMatch(/^\[RECOVERED\]/);
    expect(h.mailer.sent[0]!.text).toContain('not reported earlier');
    const notes = h.ctx.db.select().from(notifications).all();
    expect(notes.find((n) => n.event === 'down')?.status).toBe('cancelled');
  });

  it('marks notifications skipped when SMTP is not configured', async () => {
    const c = scripted();
    h = await adminHarness({ check: c.check, smtp: false });
    const p = await project();
    c.script.push('fail', 'fail');
    await step(p.id);
    await step(p.id);
    expect(h.ctx.db.select().from(notifications).get()!.status).toBe('skipped');
  });
});

describe('statistics', () => {
  /** Runs `hours` of checks every minute with an outage between the given minutes. */
  async function simulate(hours: number, outage?: [number, number]) {
    const c = scripted();
    h = await adminHarness({ check: c.check });
    const p = await project();
    const total = hours * 60;
    for (let m = 0; m < total; m++) {
      const inOutage = outage && m >= outage[0] && m < outage[1];
      c.script.push(inOutage ? 'fail' : 'up');
      await step(p.id);
    }
    return p;
  }

  it('24h uptime and segments reflect an outage; a young project is measured since its first check', async () => {
    const p = await simulate(3, [60, 90]);
    const res = await api('GET', `/api/admin/projects/${p.id}/uptime?range=24h`);
    const first = h!.ctx.db.select().from(checks).orderBy(checks.checkedAt).get()!.checkedAt;
    expect(res.body.since).toBe(first);
    expect(res.status).toBe(200);
    expect(res.body.segments).toHaveLength(48);
    expect(res.body.segments.some((s: { state: string }) => s.state === 'down')).toBe(true);
    expect(res.body.segments[0].state).toBe('no_data');
    expect(res.body.percent).toBeGreaterThan(0.8);
    expect(res.body.percent).toBeLessThan(0.86);
    expect(res.body.coverage).toBeGreaterThan(0.95);
    const rt = await api('GET', `/api/admin/projects/${p.id}/response-times?range=24h`);
    expect(rt.body.points).toHaveLength(48);
    expect(rt.body.summary).toMatchObject({ avgMs: 120, minMs: 120, maxMs: 120, lastMs: 120 });
    expect(rt.body.thresholdMs).toBe(1500);
  });

  it('rollups match raw computation, catch up, and rebuild identically', async () => {
    const p = await simulate(4, [30, 50]);
    const now = h!.clock.now();
    const raw = uptimeForRange(
      h!.ctx.db,
      { id: p.id, checkIntervalS: 60, degradedThresholdMs: 1500 },
      '7d',
      now,
    );
    const written = runRollups(h!.ctx.db, now);
    expect(written).toBeGreaterThan(0);
    expect(runRollups(h!.ctx.db, now)).toBe(0); // idempotent: nothing new
    const rolled = uptimeForRange(
      h!.ctx.db,
      { id: p.id, checkIntervalS: 60, degradedThresholdMs: 1500 },
      '7d',
      now,
    );
    expect(rolled.percent).toBeCloseTo(raw.percent!, 10);
    expect(rolled.coveredMs).toBe(raw.coveredMs);
    expect(rolled.downMs).toBe(raw.downMs);
    const before = h!.ctx.db.select().from(checkRollupsHourly).all();
    rebuildRollups(h!.ctx.db, now, 30);
    const after = h!.ctx.db.select().from(checkRollupsHourly).all();
    expect(after).toEqual(before);
    const d30 = await api('GET', `/api/admin/projects/${p.id}/uptime?range=30d`);
    expect(d30.body.segments).toHaveLength(30);
    expect(d30.body.percent).toBeCloseTo(raw.percent!, 10);
  });

  it('a project with no checks reports No data, never 100%', async () => {
    h = await adminHarness({ check: scripted().check });
    const p = await project();
    const res = await api('GET', `/api/admin/projects/${p.id}/uptime?range=7d`);
    expect(res.body.percent).toBeNull();
    expect(res.body.segments.every((s: { state: string }) => s.state === 'no_data')).toBe(true);
    h.clock.advance(HOUR);
  });
});
