import { afterEach, describe, expect, it } from 'vitest';
import { checkRollupsHourly, checks, incidents, projects, sessions } from '../../db/schema.js';
import { DAY } from '../../lib/time.js';
import { createAdmin, createHarness, type Harness } from '../../test/harness.js';
import { runRetention } from './retention.js';

let h: Harness | undefined;
afterEach(async () => {
  await h?.close();
  h = undefined;
});

describe('retention', () => {
  it('deletes raw checks older than 30 days in batches, keeps rollups and incidents', async () => {
    h = await createHarness();
    const now = h.clock.now();
    const p = h.ctx.db
      .insert(projects)
      .values({ publicSlug: 'x', nameOverride: 'X', createdAt: now - 60 * DAY, updatedAt: now })
      .returning()
      .get();
    const rows: { projectId: number; checkedAt: number; outcome: 'up' }[] = [];
    for (let i = 0; i < 12_000; i++) {
      rows.push({ projectId: p.id, checkedAt: now - 31 * DAY - i * 1000, outcome: 'up' as const });
    }
    for (let i = 0; i < 100; i++)
      rows.push({ projectId: p.id, checkedAt: now - i * 60_000, outcome: 'up' as const });
    h.ctx.db.transaction((tx) => {
      for (let i = 0; i < rows.length; i += 500)
        tx.insert(checks)
          .values(rows.slice(i, i + 500))
          .run();
    });
    h.ctx.db
      .insert(checkRollupsHourly)
      .values({
        projectId: p.id,
        hourStart: now - 31 * DAY,
        coveredMs: 1,
        downMs: 0,
        degradedMs: 0,
        pausedMs: 0,
        gapMs: 0,
        checkCount: 1,
        failCount: 0,
        rtCount: 0,
        rtSumMs: 0,
      })
      .run();
    h.ctx.db
      .insert(incidents)
      .values({
        projectId: p.id,
        startedAt: now - 300 * DAY,
        confirmedAt: now - 300 * DAY,
        causeKind: 'timeout',
      })
      .run();
    await createAdmin(h);
    h.ctx.db
      .insert(sessions)
      .values({
        idHash: 'expired',
        userId: 1,
        csrfToken: 'x',
        createdAt: 0,
        lastSeenAt: 0,
        idleExpiresAt: 1,
        absoluteExpiresAt: 1,
      })
      .run();
    const res = await runRetention(h.ctx.db, h.ctx.sqlite, h.ctx.sessions, now);
    expect(res.checks).toBe(12_000);
    expect(h.ctx.db.select().from(checks).all()).toHaveLength(100);
    expect(h.ctx.db.select().from(checkRollupsHourly).all()).toHaveLength(1);
    expect(h.ctx.db.select().from(incidents).all()).toHaveLength(1);
    expect(res.sessions).toBe(1);
  });
});
