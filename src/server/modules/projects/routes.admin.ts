import type { FastifyInstance } from 'fastify';
import { idParam } from '../../../shared/schemas/common.js';
import { projectListQuery } from '../../../shared/schemas/project.js';
import type { AppContext } from '../../context.js';
import { parse } from '../../lib/http.js';
import { ProjectsService } from './service.js';

export async function adminProjectRoutes(app: FastifyInstance, ctx: AppContext) {
  const svc = new ProjectsService(ctx);

  app.get('/projects', async (req) => ({ items: svc.list(parse(projectListQuery, req.query)) }));

  app.post('/projects', async (req, reply) => reply.code(201).send(svc.create(req.body)));

  app.get('/projects/:id', async (req) => svc.getDto(parse(idParam, req.params).id));

  app.patch('/projects/:id', async (req) => svc.update(parse(idParam, req.params).id, req.body));

  app.delete('/projects/:id', async (req, reply) => {
    await svc.delete(parse(idParam, req.params).id);
    return reply.code(204).send();
  });

  app.put('/projects/:id/technologies', async (req) =>
    svc.setTechnologies(parse(idParam, req.params).id, req.body),
  );

  app.put('/projects/:id/github', async (req) => svc.setGithub(parse(idParam, req.params).id, req.body));

  app.put('/projects/:id/visibility', async (req) =>
    svc.setVisibility(parse(idParam, req.params).id, req.body),
  );

  app.get('/projects/:id/public-preview', async (req) => svc.preview(parse(idParam, req.params).id));

  app.post('/projects/:id/public-preview', async (req) =>
    svc.preview(parse(idParam, req.params).id, req.body ?? {}),
  );

  app.delete('/projects/:id/github', async (req) => svc.unlinkGithub(parse(idParam, req.params).id));
}
