import { and, desc, eq, gt, inArray, isNotNull, isNull, lt, or, sql } from 'drizzle-orm';
import type { ErrorKind } from '../../../shared/constants.js';
import type { IncidentDto, NotificationSummaryDto, Paginated } from '../../../shared/types.js';
import type { Db } from '../../db/client.js';
import { githubRepos, incidents, notifications, projects, systemGaps } from '../../db/schema.js';
import { displayName } from '../projects/display.js';

type Tx = Pick<Db, 'insert' | 'update' | 'select'>;

export function openIncident(
  tx: Tx,
  projectId: number,
  e: {
    startedAt: number;
    confirmedAt: number;
    causeKind: ErrorKind;
    causeHttpStatus: number | null;
    causeDetail: string | null;
    failedCheckCount: number;
  },
): number {
  const row = tx
    .insert(incidents)
    .values({
      projectId,
      startedAt: e.startedAt,
      confirmedAt: e.confirmedAt,
      causeKind: e.causeKind,
      causeHttpStatus: e.causeHttpStatus,
      causeDetail: e.causeDetail,
      lastErrorKind: e.causeKind,
      failedCheckCount: e.failedCheckCount,
    })
    .returning({ id: incidents.id })
    .get();
  return row.id;
}

export function updateIncident(tx: Tx, id: number, lastErrorKind: ErrorKind) {
  tx.update(incidents)
    .set({ lastErrorKind, failedCheckCount: sql`${incidents.failedCheckCount} + 1` })
    .where(eq(incidents.id, id))
    .run();
}

export function resolveIncident(tx: Tx, id: number, resolvedAt: number, closedByPause = false) {
  tx.update(incidents)
    .set({ resolvedAt, closedByPause })
    .where(and(eq(incidents.id, id), isNull(incidents.resolvedAt)))
    .run();
}

export interface IncidentQuery {
  status: 'active' | 'resolved' | 'all';
  projectId?: number;
  cursor?: string | null;
  limit: number;
}

/** Cursor = "<startedAt>:<id>" of the last item. Newest first. */
export function listIncidents(db: Db, q: IncidentQuery, now: number): Paginated<IncidentDto> {
  const conds = [];
  if (q.status === 'active') conds.push(isNull(incidents.resolvedAt));
  if (q.status === 'resolved') conds.push(isNotNull(incidents.resolvedAt));
  if (q.projectId) conds.push(eq(incidents.projectId, q.projectId));
  if (q.cursor) {
    const [t, id] = q.cursor.split(':').map(Number);
    if (Number.isFinite(t) && Number.isFinite(id)) {
      conds.push(or(lt(incidents.startedAt, t!), and(eq(incidents.startedAt, t!), lt(incidents.id, id!))));
    }
  }
  const rows = db
    .select({ incident: incidents, project: projects, github: githubRepos })
    .from(incidents)
    .innerJoin(projects, eq(projects.id, incidents.projectId))
    .leftJoin(githubRepos, eq(githubRepos.projectId, projects.id))
    .where(conds.length ? and(...conds) : undefined)
    .orderBy(desc(incidents.startedAt), desc(incidents.id))
    .limit(q.limit + 1)
    .all();
  const page = rows.slice(0, q.limit);
  const items = toIncidentDtos(db, page, now);
  const last = page[page.length - 1];
  return {
    items,
    nextCursor: rows.length > q.limit && last ? `${last.incident.startedAt}:${last.incident.id}` : null,
  };
}

type Joined = {
  incident: typeof incidents.$inferSelect;
  project: typeof projects.$inferSelect;
  github: typeof githubRepos.$inferSelect | null;
};

export function toIncidentDtos(db: Db, rows: Joined[], now: number): IncidentDto[] {
  if (rows.length === 0) return [];
  const ids = rows.map((r) => r.incident.id);
  const notes = db.select().from(notifications).where(inArray(notifications.incidentId, ids)).all();
  const minStart = Math.min(...rows.map((r) => r.incident.startedAt));
  const gaps = db.select().from(systemGaps).where(gt(systemGaps.endedAt, minStart)).all();
  return rows.map(({ incident: i, project, github }) => {
    const end = i.resolvedAt ?? now;
    const notifs: IncidentDto['notifications'] = {};
    for (const n of notes) {
      if (n.incidentId !== i.id) continue;
      const summary: NotificationSummaryDto = {
        id: n.id,
        status: n.status,
        attempts: n.attempts,
        lastError: n.lastError,
        sentAt: n.sentAt,
      };
      notifs[n.event] = summary;
    }
    return {
      id: i.id,
      projectId: project.id,
      projectName: displayName(project, github),
      projectSlug: project.publicSlug,
      startedAt: i.startedAt,
      confirmedAt: i.confirmedAt,
      resolvedAt: i.resolvedAt,
      durationMs: Math.max(0, end - i.startedAt),
      causeKind: i.causeKind,
      causeHttpStatus: i.causeHttpStatus,
      causeDetail: i.causeDetail,
      lastErrorKind: i.lastErrorKind,
      failedCheckCount: i.failedCheckCount,
      overlapsMonitorGap: gaps.some((g) => g.startedAt < end && g.endedAt > i.startedAt),
      closedByPause: i.closedByPause,
      notifications: notifs,
    };
  });
}
