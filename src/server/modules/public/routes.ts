// Public API (ROADMAP §5.2, §7). No auth, never varies on the session, identical 404 for
// "does not exist" and "is private". Every response goes through the public DTO builder
// and a response schema that drops anything it doesn't declare.
import { eq } from 'drizzle-orm';
import type { FastifyInstance, FastifyReply } from 'fastify';
import { z } from 'zod';
import { RANGES } from '../../../shared/constants.js';
import {
  type PublicProjectCard,
  type PublicResponseSeries,
  type PublicStats,
  type PublicTechnology,
  type PublicUptime,
  publicProjectDetail,
  publicProjectList,
  publicResponseSeries,
  publicStats,
  publicTechnologyList,
  publicUptime,
  responseSchema,
} from '../../../shared/schemas/public.js';
import type { AppContext } from '../../context.js';
import { projects } from '../../db/schema.js';
import { responseSeriesForRange, uptimeForRange } from '../monitoring/stats-repo.js';
import {
  publicBarState,
  publicTechnology,
  statsInput,
  toPublicProjectCard,
  toPublicProjectDetail,
} from '../projects/public-dto.js';
import { loadAggregates, toMonitorStateDto } from '../projects/repo.js';

const PUBLIC_CACHE = 'public, max-age=30';
const NOT_FOUND = { error: { code: 'not_found', message: 'Not found.' } } as const;
const rangeQuery = z.object({ range: z.enum(RANGES).catch('24h') });
const SLUG_RE = /^[a-z0-9](?:[a-z0-9-]{0,62})$/;

/** Only `is_public = 1` rows are ever loaded here. */
const publicAggregates = (ctx: AppContext) => loadAggregates(ctx.db, undefined, eq(projects.isPublic, true));

function bySlug(ctx: AppContext, slug: unknown) {
  if (typeof slug !== 'string' || !SLUG_RE.test(slug)) return null;
  const row = ctx.db
    .select({ id: projects.id, isPublic: projects.isPublic })
    .from(projects)
    .where(eq(projects.publicSlug, slug))
    .get();
  if (!row?.isPublic) return null;
  return loadAggregates(ctx.db, [row.id])[0] ?? null;
}

const notFound = (reply: FastifyReply) => reply.code(404).send(NOT_FOUND);
const ok = <T>(reply: FastifyReply, body: T) => reply.header('cache-control', PUBLIC_CACHE).send(body);

/** Public stats (§7.5): only public projects, and only the fields they expose. */
export function computePublicStats(ctx: AppContext): PublicStats {
  const list = publicAggregates(ctx);
  const byStage: PublicStats['byStage'] = {};
  const techs = new Set<number>();
  const statusCounts = { operational: 0, degraded: 0, down: 0 };
  let withStatus = 0;
  let lastCommitAt: number | undefined;
  for (const a of list) {
    const p = a.project;
    if (p.showStage) byStage[p.stage] = (byStage[p.stage] ?? 0) + 1;
    if (p.showStack) for (const t of a.technologies) techs.add(t.id);
    if (p.showStatus && p.appUrl) {
      withStatus++;
      const s = toMonitorStateDto(p, a.state).status;
      if (s === 'operational' || s === 'degraded' || s === 'down') statusCounts[s]++;
    }
    const at = a.github?.lastCommitAt;
    if (p.showLastCommitTime && at && (lastCommitAt === undefined || at > lastCommitAt)) lastCommitAt = at;
  }
  return {
    projectCount: list.length,
    byStage,
    technologyCount: techs.size,
    ...(withStatus ? { statusCounts } : {}),
    ...(lastCommitAt !== undefined ? { lastCommitAt } : {}),
  };
}

export async function publicRoutes(app: FastifyInstance, ctx: AppContext) {
  app.get(
    '/projects',
    { schema: { response: { 200: responseSchema(publicProjectList) } } },
    async (_req, reply) => {
      const now = ctx.clock.now();
      const list = publicAggregates(ctx);
      const items = list
        .map((a) => toPublicProjectCard(a, statsInput(ctx.db, a.project, now)))
        .filter((c): c is PublicProjectCard => c !== null);
      // sort_order first, then the visible name (the slug when the name is hidden).
      const order = new Map(list.map((a) => [a.project.publicSlug, a.project.sortOrder]));
      items.sort(
        (x, y) =>
          (order.get(x.slug) ?? 0) - (order.get(y.slug) ?? 0) ||
          (x.name ?? x.slug).localeCompare(y.name ?? y.slug, 'en', { sensitivity: 'base' }),
      );
      return ok(reply, { items });
    },
  );

  app.get(
    '/projects/:slug',
    { schema: { response: { 200: responseSchema(publicProjectDetail) } } },
    async (req, reply) => {
      const a = bySlug(ctx, (req.params as { slug?: unknown }).slug);
      const detail = a ? toPublicProjectDetail(a, statsInput(ctx.db, a.project, ctx.clock.now())) : null;
      return detail ? ok(reply, detail) : notFound(reply);
    },
  );

  app.get(
    '/projects/:slug/uptime',
    { schema: { response: { 200: responseSchema(publicUptime) } } },
    async (req, reply) => {
      const a = bySlug(ctx, (req.params as { slug?: unknown }).slug);
      if (!a?.project.showUptime || !a.project.appUrl) return notFound(reply);
      const { range } = rangeQuery.parse(req.query ?? {});
      const u = uptimeForRange(ctx.db, a.project, range, ctx.clock.now());
      const body: PublicUptime = {
        range,
        percent: u.percent,
        coverage: u.coverage,
        // Only { start, end, state }: no causes, codes or durations (§7.4).
        segments: u.segments.map((s) => ({ start: s.start, end: s.end, state: publicBarState(s, u.since) })),
      };
      return ok(reply, body);
    },
  );

  app.get(
    '/projects/:slug/response-times',
    { schema: { response: { 200: responseSchema(publicResponseSeries) } } },
    async (req, reply) => {
      const a = bySlug(ctx, (req.params as { slug?: unknown }).slug);
      if (!a?.project.showResponseTime || !a.project.appUrl) return notFound(reply);
      const { range } = rangeQuery.parse(req.query ?? {});
      const series = responseSeriesForRange(ctx.db, a.project, range, ctx.clock.now());
      // Bucketed averages only: no raw checks, no threshold (§7.4).
      const body: PublicResponseSeries = {
        range,
        points: series.points.map((p) => ({ t: p.t, avgMs: p.avgMs })),
      };
      return ok(reply, body);
    },
  );

  app.get('/stats', { schema: { response: { 200: responseSchema(publicStats) } } }, async (_req, reply) =>
    ok(reply, computePublicStats(ctx)),
  );

  app.get(
    '/technologies',
    { schema: { response: { 200: responseSchema(publicTechnologyList) } } },
    async (_req, reply) => {
      const bySlugMap = new Map<string, PublicTechnology>();
      for (const a of publicAggregates(ctx)) {
        if (!a.project.showStack) continue;
        for (const t of a.technologies) bySlugMap.set(t.slug, publicTechnology(t));
      }
      const items = [...bySlugMap.values()].sort((x, y) => x.name.localeCompare(y.name));
      return ok(reply, { items });
    },
  );
}
