import { and, asc, eq, lte } from 'drizzle-orm';
import type { NotificationEvent } from '../../../shared/constants.js';
import type { Config } from '../../config.js';
import type { Db } from '../../db/client.js';
import { githubRepos, incidents, notifications, projects } from '../../db/schema.js';
import type { Clock } from '../../lib/time.js';
import type { Logger } from '../../logger.js';
import { displayName } from '../projects/display.js';
import { describeMailError, type Mailer } from './mailer.js';
import { renderIncidentEmail } from './templates.js';

/** Delay after attempt n (1-based) — ROADMAP §9.4. */
export const BACKOFF_MINUTES = [1, 5, 15, 60, 240];
export const MAX_ATTEMPTS = BACKOFF_MINUTES.length + 1;

export const backoffMs = (attempt: number) =>
  (BACKOFF_MINUTES[Math.min(attempt, BACKOFF_MINUTES.length) - 1] ?? 1) * 60_000;

type Tx = Pick<Db, 'insert' | 'update' | 'select'>;

/**
 * Enqueues a notification. UNIQUE(incident_id, event) makes this idempotent.
 * On `recovered`, a still-pending `down` is cancelled (late-down rule).
 */
export function enqueueNotification(
  tx: Tx,
  incidentId: number,
  event: NotificationEvent,
  now: number,
  opts: { smtpConfigured: boolean; cancelled?: boolean },
) {
  if (event === 'recovered') {
    tx.update(notifications)
      .set({ status: 'cancelled' })
      .where(
        and(
          eq(notifications.incidentId, incidentId),
          eq(notifications.event, 'down'),
          eq(notifications.status, 'pending'),
        ),
      )
      .run();
  }
  const status = opts.cancelled ? 'cancelled' : opts.smtpConfigured ? 'pending' : 'skipped';
  tx.insert(notifications)
    .values({ incidentId, event, status, attempts: 0, nextAttemptAt: now, createdAt: now })
    .onConflictDoNothing()
    .run();
}

export class Outbox {
  constructor(
    private readonly db: Db,
    private readonly mailer: Mailer | null,
    private readonly config: Config,
    private readonly clock: Clock,
    private readonly log: Logger,
  ) {}

  /** Sends due notifications. "At least once": the attempt is recorded before sending. */
  async processDue(limit = 10): Promise<number> {
    const now = this.clock.now();
    const due = this.db
      .select()
      .from(notifications)
      .where(and(eq(notifications.status, 'pending'), lte(notifications.nextAttemptAt, now)))
      .orderBy(asc(notifications.id))
      .limit(limit)
      .all();
    let sent = 0;
    for (const n of due) {
      if (!this.mailer) {
        this.db.update(notifications).set({ status: 'skipped' }).where(eq(notifications.id, n.id)).run();
        continue;
      }
      const attempt = n.attempts + 1;
      this.db
        .update(notifications)
        .set({ attempts: attempt, nextAttemptAt: now + backoffMs(attempt) })
        .where(eq(notifications.id, n.id))
        .run();
      try {
        const msg = this.render(n.incidentId, n.event);
        if (!msg) {
          this.db.update(notifications).set({ status: 'cancelled' }).where(eq(notifications.id, n.id)).run();
          continue;
        }
        await this.mailer.send({ to: this.config.smtp?.to ?? [], ...msg });
        this.db
          .update(notifications)
          .set({ status: 'sent', sentAt: this.clock.now(), lastError: null })
          .where(eq(notifications.id, n.id))
          .run();
        sent++;
      } catch (err) {
        const lastError = describeMailError(err);
        const failed = attempt >= MAX_ATTEMPTS;
        this.db
          .update(notifications)
          .set({ lastError, ...(failed ? { status: 'failed' as const } : {}) })
          .where(eq(notifications.id, n.id))
          .run();
        this.log.warn(
          { notificationId: n.id, attempt, failed, error: lastError },
          'notification send failed',
        );
      }
    }
    return sent;
  }

  /** Resets a failed notification so the outbox tries again. */
  retry(id: number): boolean {
    return (
      this.db
        .update(notifications)
        .set({ status: 'pending', attempts: 0, nextAttemptAt: this.clock.now(), lastError: null })
        .where(and(eq(notifications.id, id), eq(notifications.status, 'failed')))
        .run().changes > 0
    );
  }

  async sendTest(): Promise<void> {
    if (!this.mailer || !this.config.smtp) throw new Error('SMTP is not configured.');
    const now = new Date(this.clock.now()).toISOString();
    await this.mailer.send({
      to: this.config.smtp.to,
      subject: '[TEST] Project Monitor email delivery',
      text: `This is a test email from Project Monitor (${this.config.appOrigin}) sent at ${now}.`,
      html: `<p>This is a test email from Project Monitor (${this.config.appOrigin}) sent at ${now}.</p>`,
    });
  }

  private render(incidentId: number, event: NotificationEvent) {
    const row = this.db
      .select({ incident: incidents, project: projects, github: githubRepos })
      .from(incidents)
      .innerJoin(projects, eq(projects.id, incidents.projectId))
      .leftJoin(githubRepos, eq(githubRepos.projectId, projects.id))
      .where(eq(incidents.id, incidentId))
      .get();
    if (!row) return null;
    const { incident, project, github } = row;
    let downNotReported = false;
    if (event === 'recovered') {
      const down = this.db
        .select({ status: notifications.status })
        .from(notifications)
        .where(and(eq(notifications.incidentId, incidentId), eq(notifications.event, 'down')))
        .get();
      downNotReported = down?.status !== 'sent';
    }
    return renderIncidentEmail({
      event,
      projectName: displayName(project, github),
      projectId: project.id,
      appUrl: project.appUrl,
      appOrigin: this.config.appOrigin,
      startedAt: incident.startedAt,
      confirmedAt: incident.confirmedAt,
      resolvedAt: incident.resolvedAt,
      causeKind: incident.causeKind,
      causeHttpStatus: incident.causeHttpStatus,
      causeDetail: incident.causeDetail,
      downNotReported,
    });
  }
}
