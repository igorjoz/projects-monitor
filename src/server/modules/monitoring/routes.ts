import { and, desc, eq, lt, or } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { CHECK_OUTCOMES, RANGES } from '../../../shared/constants.js';
import { idParam } from '../../../shared/schemas/common.js';
import type { CheckDto, ManualCheckResultDto, Paginated } from '../../../shared/types.js';
import type { AppContext } from '../../context.js';
import { type CheckRow, checks, projects } from '../../db/schema.js';
import { notFound } from '../../lib/errors.js';
import { parse } from '../../lib/http.js';
import { loadAggregate, toMonitorStateDto } from '../projects/repo.js';
import { responseSeriesForRange, uptimeForRange } from './stats-repo.js';

const rangeQuery = z.object({ range: z.enum(RANGES).default('24h') });
const checksQuery = z.object({
  cursor: z.string().max(40).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
  outcome: z.enum(CHECK_OUTCOMES).optional(),
});

export const toCheckDto = (c: CheckRow): CheckDto => ({
  id: c.id,
  checkedAt: c.checkedAt,
  outcome: c.outcome,
  httpStatus: c.httpStatus,
  responseMs: c.responseMs,
  errorKind: c.errorKind,
  errorDetail: c.errorDetail,
  isConfirmation: c.isConfirmation,
  isManual: c.isManual,
});

export async function adminMonitoringRoutes(app: FastifyInstance, ctx: AppContext) {
  const project = (id: number) => {
    const p = ctx.db.select().from(projects).where(eq(projects.id, id)).get();
    if (!p) throw notFound();
    return p;
  };

  app.post('/projects/:id/check', async (req): Promise<ManualCheckResultDto> => {
    const { id } = parse(idParam, req.params);
    const res = await ctx.monitor.checkNow(id);
    const row = ctx.db.select().from(checks).where(eq(checks.id, res.checkId)).get()!;
    return { check: toCheckDto(row), monitor: toMonitorStateDto(project(id), res.state) };
  });

  app.post('/projects/:id/monitoring/pause', async (req) => {
    const { id } = parse(idParam, req.params);
    ctx.monitor.pause(id, 'manual');
    const a = loadAggregate(ctx.db, id)!;
    return { monitor: toMonitorStateDto(a.project, a.state) };
  });

  app.post('/projects/:id/monitoring/resume', async (req) => {
    const { id } = parse(idParam, req.params);
    ctx.monitor.resume(id);
    void ctx.monitor.runCheck(id, { manual: false });
    const a = loadAggregate(ctx.db, id)!;
    return { monitor: toMonitorStateDto(a.project, a.state) };
  });

  app.get('/projects/:id/checks', async (req): Promise<Paginated<CheckDto>> => {
    const { id } = parse(idParam, req.params);
    project(id);
    const q = parse(checksQuery, req.query);
    const conds = [eq(checks.projectId, id)];
    if (q.outcome) conds.push(eq(checks.outcome, q.outcome));
    if (q.cursor) {
      const [t, cid] = q.cursor.split(':').map(Number);
      if (Number.isFinite(t) && Number.isFinite(cid)) {
        conds.push(or(lt(checks.checkedAt, t!), and(eq(checks.checkedAt, t!), lt(checks.id, cid!)))!);
      }
    }
    const rows = ctx.db
      .select()
      .from(checks)
      .where(and(...conds))
      .orderBy(desc(checks.checkedAt), desc(checks.id))
      .limit(q.limit + 1)
      .all();
    const page = rows.slice(0, q.limit);
    const last = page[page.length - 1];
    return {
      items: page.map(toCheckDto),
      nextCursor: rows.length > q.limit && last ? `${last.checkedAt}:${last.id}` : null,
    };
  });

  app.get('/projects/:id/uptime', async (req) => {
    const p = project(parse(idParam, req.params).id);
    return uptimeForRange(ctx.db, p, parse(rangeQuery, req.query).range, ctx.clock.now());
  });

  app.get('/projects/:id/response-times', async (req) => {
    const p = project(parse(idParam, req.params).id);
    return responseSeriesForRange(ctx.db, p, parse(rangeQuery, req.query).range, ctx.clock.now());
  });
}
