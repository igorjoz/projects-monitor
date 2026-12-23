// Daily retention (ROADMAP §12.1).
import fs from 'node:fs';
import path from 'node:path';
import { and, inArray, isNotNull, lt, ne } from 'drizzle-orm';
import type { SessionStore } from '../../auth/sessions.js';
import type { Db, Sqlite } from '../../db/client.js';
import {
  checkRollupsHourly,
  checks,
  files,
  monitorPauses,
  notifications,
  systemGaps,
} from '../../db/schema.js';
import { DAY } from '../../lib/time.js';

export const RETENTION = {
  rawChecksMs: 30 * DAY,
  rollupsMs: 400 * DAY,
  notificationsMs: 90 * DAY,
  pausesAndGapsMs: 400 * DAY,
} as const;

const BATCH = 5000;
const yieldToLoop = () => new Promise<void>((r) => setImmediate(r));

export interface RetentionResult {
  checks: number;
  rollups: number;
  notifications: number;
  pauses: number;
  gaps: number;
  sessions: number;
  orphanFiles: number;
}

export async function runRetention(
  db: Db,
  sqlite: Sqlite,
  sessions: SessionStore,
  now: number,
  uploadsDir?: string,
): Promise<RetentionResult> {
  const res: RetentionResult = {
    checks: 0,
    rollups: 0,
    notifications: 0,
    pauses: 0,
    gaps: 0,
    sessions: 0,
    orphanFiles: 0,
  };
  const checkCutoff = now - RETENTION.rawChecksMs;
  // Batched delete with a yield between batches so the event loop stays responsive.
  for (;;) {
    const ids = db
      .select({ id: checks.id })
      .from(checks)
      .where(lt(checks.checkedAt, checkCutoff))
      .limit(BATCH)
      .all()
      .map((r) => r.id);
    if (ids.length === 0) break;
    res.checks += db.delete(checks).where(inArray(checks.id, ids)).run().changes;
    await yieldToLoop();
  }
  res.rollups = db
    .delete(checkRollupsHourly)
    .where(lt(checkRollupsHourly.hourStart, now - RETENTION.rollupsMs))
    .run().changes;
  res.notifications = db
    .delete(notifications)
    .where(
      and(lt(notifications.createdAt, now - RETENTION.notificationsMs), ne(notifications.status, 'failed')),
    )
    .run().changes;
  res.pauses = db
    .delete(monitorPauses)
    .where(and(isNotNull(monitorPauses.endedAt), lt(monitorPauses.endedAt, now - RETENTION.pausesAndGapsMs)))
    .run().changes;
  res.gaps = db
    .delete(systemGaps)
    .where(lt(systemGaps.endedAt, now - RETENTION.pausesAndGapsMs))
    .run().changes;
  res.sessions = sessions.purgeExpired(now);
  if (uploadsDir) res.orphanFiles = sweepOrphanFiles(db, path.join(uploadsDir, 'logos'));

  sqlite.pragma('incremental_vacuum(2000)');
  sqlite.pragma('optimize');
  if (new Date(now).getUTCDay() === 0) sqlite.pragma('wal_checkpoint(TRUNCATE)');
  return res;
}

/** Deletes files on disk that have no `files` row (e.g. after a crash mid-upload). */
function sweepOrphanFiles(db: Db, dir: string): number {
  if (!fs.existsSync(dir)) return 0;
  const known = new Set(
    db
      .select({ id: files.id })
      .from(files)
      .all()
      .map((r) => r.id),
  );
  let removed = 0;
  for (const name of fs.readdirSync(dir)) {
    const id = name.split('.')[0]!;
    if (name.endsWith('.tmp') || !known.has(id)) {
      fs.rmSync(path.join(dir, name), { force: true });
      removed++;
    }
  }
  return removed;
}

export const countRows = (sqlite: Sqlite, table: string): number =>
  (sqlite.prepare(`SELECT count(*) AS n FROM "${table.replace(/"/g, '')}"`).get() as { n: number }).n;
