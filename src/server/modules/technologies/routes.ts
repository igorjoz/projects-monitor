import { asc, eq, sql } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { idParam } from '../../../shared/schemas/common.js';
import { technologyCreateBody, technologyPatchBody } from '../../../shared/schemas/project.js';
import type { TechnologyDto } from '../../../shared/types.js';
import { slugify } from '../../../shared/url.js';
import type { AppContext } from '../../context.js';
import { projectTechnologies, technologies } from '../../db/schema.js';
import { badRequest, conflict, notFound } from '../../lib/errors.js';
import { parse } from '../../lib/http.js';
import { toTechnologyDto } from '../projects/repo.js';
import { getSimpleIcon, searchSimpleIcons } from './simple-icons.js';

export async function adminTechnologyRoutes(app: FastifyInstance, ctx: AppContext) {
  const { db } = ctx;

  const getOne = (id: number): TechnologyDto => {
    const t = db.select().from(technologies).where(eq(technologies.id, id)).get();
    if (!t) throw notFound();
    return toTechnologyDto(t);
  };

  app.get('/technologies', async () => {
    const usage = sql<number>`(select count(*) from ${projectTechnologies} where ${projectTechnologies.technologyId} = ${technologies.id})`;
    const rows = db
      .select({ t: technologies, usage })
      .from(technologies)
      .orderBy(asc(sql`lower(${technologies.name})`))
      .all();
    return { items: rows.map((r) => ({ ...toTechnologyDto(r.t), usageCount: r.usage })) };
  });

  app.get('/technologies/icon-search', async (req) => {
    const { q } = parse(z.object({ q: z.string().max(60).default('') }), req.query);
    return { items: await searchSimpleIcons(q) };
  });

  app.post('/technologies', async (req, reply) => {
    const body = parse(technologyCreateBody, req.body);
    const icon = body.simpleIconSlug ? await getSimpleIcon(body.simpleIconSlug) : null;
    if (body.simpleIconSlug && !icon) throw badRequest('Unknown icon.', { simpleIconSlug: 'Unknown icon.' });
    const slug = body.slug ?? slugify(body.name);
    if (!slug) throw badRequest('Name must contain letters or digits.', { name: 'Invalid name.' });
    if (db.select({ id: technologies.id }).from(technologies).where(eq(technologies.slug, slug)).get()) {
      throw conflict('A technology with this name already exists.', { name: 'Already exists.' });
    }
    const row = db
      .insert(technologies)
      .values({
        slug,
        name: body.name,
        iconSvgPath: icon?.path ?? null,
        iconHex: icon?.hex ?? null,
        isCustom: true,
        createdAt: ctx.clock.now(),
      })
      .returning()
      .get();
    return reply.code(201).send(toTechnologyDto(row));
  });

  app.patch('/technologies/:id', async (req) => {
    const { id } = parse(idParam, req.params);
    const body = parse(technologyPatchBody, req.body);
    getOne(id);
    let iconPatch = {};
    if (body.simpleIconSlug !== undefined) {
      if (body.simpleIconSlug === null) iconPatch = { iconSvgPath: null, iconHex: null };
      else {
        const icon = await getSimpleIcon(body.simpleIconSlug);
        if (!icon) throw badRequest('Unknown icon.', { simpleIconSlug: 'Unknown icon.' });
        iconPatch = { iconSvgPath: icon.path, iconHex: icon.hex };
      }
    }
    db.update(technologies)
      .set({ ...(body.name ? { name: body.name } : {}), ...iconPatch })
      .where(eq(technologies.id, id))
      .run();
    return getOne(id);
  });

  app.delete('/technologies/:id', async (req, reply) => {
    const { id } = parse(idParam, req.params);
    if (db.delete(technologies).where(eq(technologies.id, id)).run().changes === 0) throw notFound();
    return reply.code(204).send();
  });
}
