// Monitoring engine (ROADMAP §8): scheduling, checks, state transitions, incidents, pauses.
import { and, eq, isNotNull, isNull, lte, ne, sql } from 'drizzle-orm';
import { MANUAL_ACTION_THROTTLE_MS, type PauseReason } from '../../../shared/constants.js';
import type { Db } from '../../db/client.js';
import {
  checks,
  type MonitorStateRow,
  monitorPauses,
  monitorState,
  type ProjectRow,
  projects,
  systemGaps,
} from '../../db/schema.js';
import { AppError, tooManyRequests } from '../../lib/errors.js';
import { getKvNumber, KV, setKv } from '../../lib/kv.js';
import type { Resolver } from '../../lib/safe-fetch.js';
import { Semaphore } from '../../lib/semaphore.js';
import type { Clock } from '../../lib/time.js';
import type { Logger } from '../../logger.js';
import { openIncident, resolveIncident, updateIncident } from '../incidents/service.js';
import { enqueueNotification } from '../notifications/outbox.js';
import { type CheckResult, performCheck } from './checker.js';
import { nextState } from './state-machine.js';

type Tx = Parameters<Parameters<Db['transaction']>[0]>[0];

export interface MonitorDeps {
  db: Db;
  clock: Clock;
  log: Logger;
  concurrency: number;
  allowPrivateTargets: boolean;
  smtpConfigured: boolean;
  resolver?: Resolver;
  /** Replaceable for tests. */
  check?: typeof performCheck;
}

export interface CheckRunResult {
  checkId: number;
  result: CheckResult;
  state: MonitorStateRow;
}

/** Gap since the last tick above which a system gap (monitor offline) is recorded. */
export const SYSTEM_GAP_THRESHOLD_MS = 120_000;
export const STARTUP_JITTER_MS = 30_000;

export class MonitorService {
  private readonly semaphore: Semaphore;
  private readonly inFlight = new Map<number, Promise<CheckRunResult | null>>();
  private readonly lastManual = new Map<number, number>();
  private readonly check: typeof performCheck;
  lastTickAt: number | null = null;

  constructor(private readonly d: MonitorDeps) {
    this.semaphore = new Semaphore(d.concurrency);
    this.check = d.check ?? performCheck;
  }

  get concurrencyInUse() {
    return this.semaphore.inUse;
  }

  get inFlightCount() {
    return this.inFlight.size;
  }

  // ─── Startup ───────────────────────────────────────────────────────────────

  /** Records a system gap if the previous process stopped ticking, and spreads the next checks. */
  recoverOnStartup(random: () => number = Math.random) {
    const now = this.d.clock.now();
    const lastTick = getKvNumber(this.d.db, KV.lastTickAt);
    const gap =
      lastTick !== null && now - lastTick > SYSTEM_GAP_THRESHOLD_MS
        ? { startedAt: lastTick, endedAt: now }
        : null;
    this.d.db.transaction((tx) => {
      if (gap) tx.insert(systemGaps).values(gap).run();
      // Repair: every project with a URL has a state row.
      const missing = tx
        .select({ p: projects })
        .from(projects)
        .leftJoin(monitorState, eq(monitorState.projectId, projects.id))
        .where(and(isNotNull(projects.appUrl), isNull(monitorState.projectId)))
        .all();
      for (const { p } of missing) this.insertState(tx, p, now);
      const states = tx.select().from(monitorState).where(ne(monitorState.status, 'paused')).all();
      for (const s of states) {
        tx.update(monitorState)
          .set({ nextCheckAt: now + Math.floor(random() * STARTUP_JITTER_MS) })
          .where(eq(monitorState.projectId, s.projectId))
          .run();
      }
    });
    if (gap) this.d.log.warn(gap, 'monitor was offline; system gap recorded');
    return gap;
  }

  // ─── Scheduling ────────────────────────────────────────────────────────────

  /**
   * Launches all due checks and returns immediately with a promise for their completion.
   * Each project is checked at most once at a time (in-flight set); concurrency is capped by the semaphore.
   */
  tick(): { launched: number; done: Promise<void> } {
    const now = this.d.clock.now();
    this.lastTickAt = now;
    setKv(this.d.db, KV.lastTickAt, now, now);
    const due = this.d.db
      .select({ projectId: monitorState.projectId })
      .from(monitorState)
      .innerJoin(projects, eq(projects.id, monitorState.projectId))
      .where(
        and(
          lte(monitorState.nextCheckAt, now),
          ne(monitorState.status, 'paused'),
          isNotNull(projects.appUrl),
          eq(projects.monitoringEnabled, true),
        ),
      )
      .orderBy(monitorState.nextCheckAt)
      .limit(100)
      .all();
    const runs: Promise<unknown>[] = [];
    for (const { projectId } of due) {
      if (this.inFlight.has(projectId)) continue;
      runs.push(this.runCheck(projectId, { manual: false }));
    }
    return { launched: runs.length, done: Promise.allSettled(runs).then(() => undefined) };
  }

  /** Runs (or joins) a check for one project. Resolves to null if the project can't be checked. */
  runCheck(projectId: number, opts: { manual: boolean }): Promise<CheckRunResult | null> {
    const existing = this.inFlight.get(projectId);
    if (existing) return existing;
    const p = this.semaphore
      .run(() => this.execute(projectId, opts.manual))
      .catch((err) => {
        this.d.log.error({ projectId, err: { message: String(err?.message ?? err) } }, 'check failed');
        return null;
      })
      .finally(() => this.inFlight.delete(projectId));
    this.inFlight.set(projectId, p);
    return p;
  }

  /** Manual "Check now" from the admin panel. Throttled per project. */
  async checkNow(projectId: number): Promise<CheckRunResult> {
    const project = this.getProject(projectId);
    if (!project.appUrl) throw new AppError(409, 'not_monitored', 'Add an app URL to enable monitoring.');
    const state = this.getState(projectId);
    if (!state || state.status === 'paused' || !project.monitoringEnabled) {
      throw new AppError(409, 'paused', 'Monitoring is paused. Resume it to run checks.');
    }
    const now = this.d.clock.now();
    const last = this.lastManual.get(projectId);
    if (!this.inFlight.has(projectId) && last !== undefined && now - last < MANUAL_ACTION_THROTTLE_MS) {
      throw tooManyRequests('Wait a few seconds before checking again.');
    }
    this.lastManual.set(projectId, now);
    const res = await this.runCheck(projectId, { manual: true });
    if (!res) throw new AppError(409, 'check_skipped', 'The check could not run. Try again.');
    return res;
  }

  private async execute(projectId: number, manual: boolean): Promise<CheckRunResult | null> {
    const project = this.d.db.select().from(projects).where(eq(projects.id, projectId)).get();
    const before = this.getState(projectId);
    if (!project?.appUrl || !before || before.status === 'paused' || !project.monitoringEnabled) return null;
    const url = project.appUrl;
    const startedAt = this.d.clock.now();
    const result = await this.check(url, startedAt, {
      timeoutMs: project.timeoutMs,
      degradedThresholdMs: project.degradedThresholdMs,
      allowPrivate: this.d.allowPrivateTargets,
      resolver: this.d.resolver,
    });
    return this.d.db.transaction((tx) => {
      // Re-read: the project may have been paused, deleted or re-pointed while the check ran.
      const p = tx.select().from(projects).where(eq(projects.id, projectId)).get();
      const s = tx.select().from(monitorState).where(eq(monitorState.projectId, projectId)).get();
      if (!p || !s || p.appUrl !== url || s.status === 'paused' || !p.monitoringEnabled) return null;
      return this.applyResult(tx, p, s, result, manual);
    });
  }

  private applyResult(
    tx: Tx,
    p: ProjectRow,
    s: MonitorStateRow,
    result: CheckResult,
    manual: boolean,
  ): CheckRunResult {
    const now = this.d.clock.now();
    const check = tx
      .insert(checks)
      .values({
        projectId: p.id,
        checkedAt: result.checkedAt,
        outcome: result.outcome,
        httpStatus: result.httpStatus,
        responseMs: result.responseMs,
        errorKind: result.errorKind,
        errorDetail: result.errorDetail,
        isConfirmation: s.consecutiveFailures > 0,
        isManual: manual,
      })
      .returning({ id: checks.id })
      .get();

    const sm = nextState(
      {
        status: s.status,
        consecutiveFailures: s.consecutiveFailures,
        consecutiveSlow: s.consecutiveSlow,
        firstFailureAt: s.firstFailureAt,
        lastFailureKind: s.lastFailureKind,
        openIncidentId: s.openIncidentId,
      },
      result,
      { failureThreshold: p.failureThreshold, checkIntervalMs: p.checkIntervalS * 1000 },
    );

    let openIncidentId = s.openIncidentId;
    for (const e of sm.effects) {
      if (e.type === 'openIncident') {
        openIncidentId = openIncident(tx, p.id, e);
        enqueueNotification(tx, openIncidentId, 'down', now, { smtpConfigured: this.d.smtpConfigured });
      } else if (e.type === 'updateIncident' && openIncidentId) {
        updateIncident(tx, openIncidentId, e.lastErrorKind);
      } else if (e.type === 'resolveIncident' && openIncidentId) {
        resolveIncident(tx, openIncidentId, e.resolvedAt);
        enqueueNotification(tx, openIncidentId, 'recovered', now, { smtpConfigured: this.d.smtpConfigured });
        openIncidentId = null;
      }
    }

    const state = tx
      .update(monitorState)
      .set({
        status: sm.state.status,
        consecutiveFailures: sm.state.consecutiveFailures,
        consecutiveSlow: sm.state.consecutiveSlow,
        firstFailureAt: sm.state.firstFailureAt,
        lastFailureKind: sm.state.lastFailureKind,
        nextCheckAt: sm.nextCheckAt,
        lastCheckAt: result.checkedAt,
        lastResponseMs: result.responseMs,
        lastHttpStatus: result.httpStatus,
        openIncidentId,
        ...(sm.statusChanged ? { statusChangedAt: result.checkedAt } : {}),
      })
      .where(eq(monitorState.projectId, p.id))
      .returning()
      .get();
    return { checkId: check.id, result, state };
  }

  // ─── Lifecycle hooks (called by the projects service, inside its transaction) ─

  /** Creates the monitor state for a project that just got a URL. */
  insertState(tx: Tx, p: Pick<ProjectRow, 'id' | 'monitoringEnabled' | 'stage'>, now: number) {
    const paused = !p.monitoringEnabled || p.stage === 'archived';
    tx.insert(monitorState)
      .values({
        projectId: p.id,
        status: paused ? 'paused' : 'pending',
        nextCheckAt: paused ? null : now,
        statusChangedAt: now,
      })
      .onConflictDoNothing()
      .run();
    if (paused) this.openPause(tx, p.id, now, p.stage === 'archived' ? 'archived' : 'manual');
  }

  /** URL added, changed or removed. Resets state so old and new history don't mix (ROADMAP §8.7). */
  onUrlChanged(tx: Tx, p: ProjectRow, oldUrl: string | null, now: number) {
    if (oldUrl === p.appUrl) return;
    const s = tx.select().from(monitorState).where(eq(monitorState.projectId, p.id)).get();
    if (s?.openIncidentId) this.closeIncidentWithoutRecovery(tx, s.openIncidentId, now);
    if (!p.appUrl) {
      this.closePause(tx, p.id, now);
      tx.delete(monitorState).where(eq(monitorState.projectId, p.id)).run();
      return;
    }
    if (!s) {
      this.insertState(tx, p, now);
      return;
    }
    const paused = s.status === 'paused';
    tx.update(monitorState)
      .set({
        status: paused ? 'paused' : 'pending',
        consecutiveFailures: 0,
        consecutiveSlow: 0,
        firstFailureAt: null,
        lastFailureKind: null,
        openIncidentId: null,
        lastCheckAt: null,
        lastResponseMs: null,
        lastHttpStatus: null,
        nextCheckAt: paused ? null : now,
        statusChangedAt: now,
      })
      .where(eq(monitorState.projectId, p.id))
      .run();
  }

  pause(projectId: number, reason: PauseReason = 'manual') {
    const now = this.d.clock.now();
    this.d.db.transaction((tx) => {
      const p = tx.select().from(projects).where(eq(projects.id, projectId)).get();
      if (!p) throw new AppError(404, 'not_found', 'Not found.');
      tx.update(projects)
        .set({ monitoringEnabled: false, updatedAt: now })
        .where(eq(projects.id, p.id))
        .run();
      this.pauseInTx(tx, p.id, now, reason);
    });
  }

  pauseInTx(tx: Tx, projectId: number, now: number, reason: PauseReason) {
    const s = tx.select().from(monitorState).where(eq(monitorState.projectId, projectId)).get();
    if (!s || s.status === 'paused') {
      if (s) this.openPause(tx, projectId, now, reason);
      return;
    }
    if (s.openIncidentId) this.closeIncidentWithoutRecovery(tx, s.openIncidentId, now);
    tx.update(monitorState)
      .set({
        status: 'paused',
        openIncidentId: null,
        consecutiveFailures: 0,
        consecutiveSlow: 0,
        firstFailureAt: null,
        nextCheckAt: null,
        statusChangedAt: now,
      })
      .where(eq(monitorState.projectId, projectId))
      .run();
    this.openPause(tx, projectId, now, reason);
  }

  resume(projectId: number) {
    const now = this.d.clock.now();
    this.d.db.transaction((tx) => {
      const p = tx.select().from(projects).where(eq(projects.id, projectId)).get();
      if (!p) throw new AppError(404, 'not_found', 'Not found.');
      if (p.stage === 'archived') {
        throw new AppError(409, 'archived', 'Archived projects are not monitored. Change the stage first.');
      }
      tx.update(projects).set({ monitoringEnabled: true, updatedAt: now }).where(eq(projects.id, p.id)).run();
      this.resumeInTx(tx, p.id, now);
    });
  }

  resumeInTx(tx: Tx, projectId: number, now: number) {
    this.closePause(tx, projectId, now);
    tx.update(monitorState)
      .set({
        status: 'pending',
        consecutiveFailures: 0,
        consecutiveSlow: 0,
        firstFailureAt: null,
        lastFailureKind: null,
        nextCheckAt: now,
        statusChangedAt: now,
      })
      .where(and(eq(monitorState.projectId, projectId), eq(monitorState.status, 'paused')))
      .run();
  }

  private closeIncidentWithoutRecovery(tx: Tx, incidentId: number, now: number) {
    resolveIncident(tx, incidentId, now, true);
    // No recovery email for a pause/URL change (ROADMAP §8.7).
    enqueueNotification(tx, incidentId, 'recovered', now, {
      smtpConfigured: this.d.smtpConfigured,
      cancelled: true,
    });
  }

  private openPause(tx: Tx, projectId: number, now: number, reason: PauseReason) {
    tx.insert(monitorPauses).values({ projectId, startedAt: now, reason }).onConflictDoNothing().run();
  }

  private closePause(tx: Tx, projectId: number, now: number) {
    tx.update(monitorPauses)
      .set({ endedAt: sql`max(${now}, ${monitorPauses.startedAt})` })
      .where(and(eq(monitorPauses.projectId, projectId), isNull(monitorPauses.endedAt)))
      .run();
  }

  private getProject(projectId: number): ProjectRow {
    const p = this.d.db.select().from(projects).where(eq(projects.id, projectId)).get();
    if (!p) throw new AppError(404, 'not_found', 'Not found.');
    return p;
  }

  private getState(projectId: number) {
    return this.d.db.select().from(monitorState).where(eq(monitorState.projectId, projectId)).get();
  }
}
