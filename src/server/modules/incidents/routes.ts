import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { idParam } from '../../../shared/schemas/common.js';
import type { AppContext } from '../../context.js';
import { AppError } from '../../lib/errors.js';
import { parse } from '../../lib/http.js';
import { describeMailError } from '../notifications/mailer.js';
import { listIncidents } from './service.js';

const query = z.object({
  status: z.enum(['active', 'resolved', 'all']).default('all'),
  projectId: z.coerce.number().int().positive().optional(),
  cursor: z.string().max(40).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});

export async function adminIncidentRoutes(app: FastifyInstance, ctx: AppContext) {
  app.get('/incidents', async (req) => listIncidents(ctx.db, parse(query, req.query), ctx.clock.now()));

  app.post('/notifications/:id/retry', async (req, reply) => {
    const { id } = parse(idParam, req.params);
    if (!ctx.outbox.retry(id))
      throw new AppError(409, 'conflict', 'Only failed notifications can be retried.');
    void ctx.jobs.runNow('outbox').catch(() => {});
    return reply.code(202).send({ ok: true });
  });

  app.post('/notifications/test', async () => {
    if (!ctx.mailer) throw new AppError(409, 'smtp_not_configured', 'SMTP is not configured.');
    try {
      await ctx.outbox.sendTest();
    } catch (err) {
      throw new AppError(502, 'smtp_error', `Email delivery failed: ${describeMailError(err)}`);
    }
    return { ok: true };
  });
}
