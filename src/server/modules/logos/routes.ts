import fs from 'node:fs';
import fastifyMultipart from '@fastify/multipart';
import type { FastifyInstance } from 'fastify';
import { idParam } from '../../../shared/schemas/common.js';
import { projectLogoModeBody } from '../../../shared/schemas/project.js';
import type { AppContext } from '../../context.js';
import { AppError, badRequest } from '../../lib/errors.js';
import { parse } from '../../lib/http.js';
import { ProjectsService } from '../projects/service.js';
import { MAX_UPLOAD_BYTES } from './image.js';
import { fileTooLarge } from './service.js';

/** Admin logo routes (ROADMAP §5.4). Mounted inside the guarded /api/admin scope. */
export async function adminLogoRoutes(app: FastifyInstance, ctx: AppContext) {
  const projects = new ProjectsService(ctx);
  // Scoped to this plugin: no other route accepts multipart bodies.
  await app.register(async (scope) => {
    await scope.register(fastifyMultipart, {
      limits: { fileSize: MAX_UPLOAD_BYTES, files: 1, fields: 0, parts: 1, headerPairs: 50 },
    });

    scope.post('/projects/:id/logo', async (req) => {
      const { id } = parse(idParam, req.params);
      if (!req.isMultipart()) {
        throw new AppError(415, 'unsupported_media_type', 'Send the logo as multipart/form-data.');
      }
      let buf: Buffer;
      try {
        const part = await req.file();
        if (part?.fieldname !== 'file') throw badRequest('Attach the image in the "file" field.');
        buf = await part.toBuffer();
      } catch (err) {
        if (err instanceof AppError) throw err;
        const code = (err as { code?: string }).code;
        if (code === 'FST_REQ_FILE_TOO_LARGE') throw fileTooLarge();
        if (code === 'FST_FILES_LIMIT' || code === 'FST_FIELDS_LIMIT' || code === 'FST_PARTS_LIMIT') {
          throw badRequest('Send exactly one file in the "file" field.');
        }
        throw badRequest('The upload could not be read.');
      }
      await ctx.logos.upload(id, buf);
      return projects.getDto(id);
    });
  });

  app.post('/projects/:id/logo/favicon', async (req) => {
    const { id } = parse(idParam, req.params);
    await ctx.logos.refetchNow(id);
    return projects.getDto(id);
  });

  app.delete('/projects/:id/logo', async (req) => {
    const { id } = parse(idParam, req.params);
    await ctx.logos.removeUpload(id);
    return projects.getDto(id);
  });

  app.patch('/projects/:id/logo', async (req) => {
    const { id } = parse(idParam, req.params);
    ctx.logos.setMode(id, parse(projectLogoModeBody, req.body).logoMode);
    return projects.getDto(id);
  });
}

/** `GET /api/logos/:fileId` (ROADMAP §11.6): access-checked, one 404 for every refusal. */
export async function logoRoutes(app: FastifyInstance, ctx: AppContext) {
  app.get('/logos/:fileId', async (req, reply) => {
    // No validation errors here: anything malformed is the same 404 as a private logo.
    const fileId = (req.params as { fileId?: unknown }).fileId;
    const v = (req.query as { v?: unknown }).v;
    const served =
      typeof fileId === 'string'
        ? ctx.logos.serve(fileId.toLowerCase(), Boolean(req.admin), typeof v === 'string' ? v : undefined)
        : null;
    if (!served) return reply.code(404).send({ error: { code: 'not_found', message: 'Not found.' } });
    return reply
      .header('content-type', served.mime)
      .header('x-content-type-options', 'nosniff')
      .header('content-security-policy', "default-src 'none'; sandbox")
      .header('content-disposition', 'inline')
      .header('cache-control', served.cacheControl)
      .send(fs.createReadStream(served.filePath));
  });
}
