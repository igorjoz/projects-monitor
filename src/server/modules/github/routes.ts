import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { idParam } from '../../../shared/schemas/common.js';
import type { GithubDto, GithubRepoOptionDto, GithubStatusDto } from '../../../shared/types.js';
import type { AppContext } from '../../context.js';
import { parse } from '../../lib/http.js';

const reposQuery = z.object({ q: z.string().max(100).optional() });

export async function adminGithubRoutes(app: FastifyInstance, ctx: AppContext) {
  app.get('/github/status', async (): Promise<GithubStatusDto> => ctx.github.status());

  app.get(
    '/github/repos',
    async (req): Promise<{ items: GithubRepoOptionDto[] }> => ({
      items: await ctx.github.listRepos(parse(reposQuery, req.query).q),
    }),
  );

  app.post(
    '/projects/:id/sync',
    async (req): Promise<{ github: GithubDto }> => ({
      github: await ctx.github.syncNow(parse(idParam, req.params).id),
    }),
  );
}
