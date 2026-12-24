import { eq } from 'drizzle-orm';
import { afterEach, describe, expect, it } from 'vitest';
import type { SystemDto } from '../../../shared/types.js';
import { checks, monitorState } from '../../db/schema.js';
import { adminHarness } from '../../test/harness.js';

type H = Awaited<ReturnType<typeof adminHarness>>;
let h: H | undefined;
afterEach(async () => {
  await h?.close();
  h = undefined;
});

const getSystem = async () =>
  (
    await h!.app.inject({ method: 'GET', url: '/api/admin/system', headers: h!.auth.headers })
  ).json<SystemDto>();

describe('GET /api/admin/system', () => {
  it('reports tick lag, checks per minute and db stats', async () => {
    h = await adminHarness();
    expect((await getSystem()).monitor).toMatchObject({ tickLagMs: null, checksPerMinute: 0, inFlight: 0 });

    const p = (
      await h.app.inject({
        method: 'POST',
        url: '/api/admin/projects',
        headers: h.auth.headers,
        payload: { appUrl: 'https://lag.example.com' },
      })
    ).json<{ id: number }>();
    const now = h.clock.now();
    h.ctx.db
      .update(monitorState)
      .set({ nextCheckAt: now - 45_000 })
      .where(eq(monitorState.projectId, p.id))
      .run();
    for (let i = 0; i < 20; i++)
      h.ctx.db
        .insert(checks)
        .values({ projectId: p.id, checkedAt: now - i * 30_000, outcome: 'up', responseMs: 100 })
        .run();
    // One check from outside the 10-minute window is ignored.
    h.ctx.db
      .insert(checks)
      .values({ projectId: p.id, checkedAt: now - 11 * 60_000, outcome: 'up' })
      .run();

    const s = await getSystem();
    expect(s.monitor.tickLagMs).toBe(45_000);
    expect(s.monitor.checksPerMinute).toBe(2);
    expect(s.db.rows.checks).toBe(21);

    // A check scheduled in the future is no lag.
    h.ctx.db
      .update(monitorState)
      .set({ nextCheckAt: now + 30_000 })
      .where(eq(monitorState.projectId, p.id))
      .run();
    expect((await getSystem()).monitor.tickLagMs).toBe(0);
  });
});
