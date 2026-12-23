import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import fastifyCookie from '@fastify/cookie';
import fastifyHelmet from '@fastify/helmet';
import fastifyRateLimit from '@fastify/rate-limit';
import fastifyStatic from '@fastify/static';
import Fastify, { type FastifyBaseLogger, type FastifyError, type FastifyInstance } from 'fastify';
import { ZodError } from 'zod';
import { THEME_INIT_SCRIPT } from '../shared/theme-init.js';
import { adminGuard, registerSessionHook } from './auth/plugin.js';
import { authRoutes } from './auth/routes.js';
import type { AppContext } from './context.js';
import { AppError } from './lib/errors.js';
import { adminGithubRoutes } from './modules/github/routes.js';
import { adminIncidentRoutes } from './modules/incidents/routes.js';
import { adminLogoRoutes, logoRoutes } from './modules/logos/routes.js';
import { adminMonitoringRoutes } from './modules/monitoring/routes.js';
import { adminProjectRoutes } from './modules/projects/routes.admin.js';
import { publicRoutes } from './modules/public/routes.js';
import { healthStatus } from './modules/system/health.js';
import { adminSystemRoutes } from './modules/system/routes.js';
import { adminTechnologyRoutes } from './modules/technologies/routes.js';

export const THEME_SCRIPT_HASH = `'sha256-${crypto.createHash('sha256').update(THEME_INIT_SCRIPT).digest('base64')}'`;

/** dist/server/app.js → dist/web; src/server/app.ts → dist/web (after a build). */
const DEFAULT_WEB_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../dist/web');

const routeRegistry = new WeakMap<FastifyInstance, { method: string; url: string }[]>();

/** All registered routes (method + URL), recorded via the onRoute hook. Used by tests. */
export const registeredRoutes = (app: FastifyInstance) => routeRegistry.get(app) ?? [];

export interface BuildAppOptions {
  /** Directory with the built SPA. Static serving is skipped if it doesn't exist. */
  webRoot?: string;
  /** Use the context logger for request logging (default true outside tests). */
  logRequests?: boolean;
}

export async function buildApp(ctx: AppContext, opts: BuildAppOptions = {}): Promise<FastifyInstance> {
  const app: FastifyInstance = Fastify({
    loggerInstance: opts.logRequests === false ? undefined : (ctx.log as unknown as FastifyBaseLogger),
    logger: opts.logRequests === false ? false : undefined,
    trustProxy: ctx.config.trustProxy,
    bodyLimit: 256 * 1024,
    routerOptions: { ignoreTrailingSlash: true },
  });

  const routes: { method: string; url: string }[] = [];
  routeRegistry.set(app, routes);
  app.addHook('onRoute', (r) => {
    for (const method of [r.method].flat()) if (method !== 'HEAD') routes.push({ method, url: r.url });
  });

  await app.register(fastifyCookie);
  await app.register(fastifyHelmet, {
    contentSecurityPolicy: {
      useDefaults: false,
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'", THEME_SCRIPT_HASH],
        styleSrc: ["'self'"],
        // Recharts and Radix set inline style attributes (ROADMAP §6.8).
        styleSrcAttr: ["'unsafe-inline'"],
        imgSrc: ["'self'", 'data:'],
        fontSrc: ["'self'"],
        connectSrc: ["'self'"],
        objectSrc: ["'none'"],
        baseUri: ["'none'"],
        frameAncestors: ["'none'"],
        formAction: ["'self'"],
      },
    },
    // HSTS is set by the host reverse proxy, Caddy (one place).
    strictTransportSecurity: false,
    crossOriginEmbedderPolicy: false,
    crossOriginResourcePolicy: { policy: 'same-origin' },
    referrerPolicy: { policy: 'strict-origin-when-cross-origin' },
  });
  app.addHook('onSend', async (_req, reply) => {
    reply.header('permissions-policy', 'camera=(), microphone=(), geolocation=()');
  });
  await app.register(fastifyRateLimit, {
    global: true,
    max: 300,
    timeWindow: '1 minute',
    allowList: (req) => req.url === '/healthz',
    errorResponseBuilder: (_req, context) => {
      const err = new AppError(429, 'too_many_requests', `Too many requests. Try again in ${context.after}.`);
      return err as unknown as object;
    },
  });

  registerSessionHook(app, ctx);

  app.setErrorHandler((err: FastifyError | AppError | ZodError, req, reply) => {
    if (err instanceof AppError) {
      return reply.code(err.status).send({
        error: { code: err.code, message: err.message, ...(err.fields ? { fields: err.fields } : {}) },
      });
    }
    if (err instanceof ZodError) {
      return reply.code(400).send({ error: { code: 'validation_error', message: 'Invalid request.' } });
    }
    const status = (err as FastifyError).statusCode ?? 500;
    if (status < 500) {
      const code =
        status === 413 ? 'payload_too_large' : status === 415 ? 'unsupported_media_type' : 'bad_request';
      return reply
        .code(status)
        .send({ error: { code, message: status === 413 ? 'Request too large.' : 'Bad request.' } });
    }
    req.log.error({ err: { message: err.message, code: (err as FastifyError).code } }, 'unhandled error');
    return reply.code(500).send({ error: { code: 'internal_error', message: 'Something went wrong.' } });
  });

  // Every API response is uncacheable unless a route opts in.
  app.addHook('onSend', async (req, reply) => {
    if (req.url.startsWith('/api/') && !reply.hasHeader('cache-control'))
      reply.header('cache-control', 'no-store');
  });

  app.get('/healthz', async (_req, reply) => {
    const h = healthStatus(ctx);
    reply.header('cache-control', 'no-store');
    return reply.code(h.status === 'ok' ? 200 : 503).send(h);
  });

  await app.register((instance) => authRoutes(instance, ctx), { prefix: '/api/auth' });

  // One guard for the entire /api/admin prefix, so no route can be forgotten (ROADMAP §6.7).
  await app.register(
    async (admin) => {
      admin.addHook('preHandler', adminGuard(ctx));
      await adminProjectRoutes(admin, ctx);
      await adminMonitoringRoutes(admin, ctx);
      await adminIncidentRoutes(admin, ctx);
      await adminGithubRoutes(admin, ctx);
      await adminLogoRoutes(admin, ctx);
      await adminTechnologyRoutes(admin, ctx);
      await adminSystemRoutes(admin, ctx);
    },
    { prefix: '/api/admin' },
  );

  await app.register((instance) => publicRoutes(instance, ctx), { prefix: '/api/public' });

  // Logos are served by an access-checked route; there is no static uploads directory (ROADMAP §11.6).
  await app.register((instance) => logoRoutes(instance, ctx), { prefix: '/api' });

  const webRoot = opts.webRoot ?? DEFAULT_WEB_ROOT;
  const hasWeb = fs.existsSync(path.join(webRoot, 'index.html'));
  if (hasWeb) {
    await app.register(fastifyStatic, {
      root: webRoot,
      wildcard: false,
      index: false,
      setHeaders(res, filePath) {
        if (filePath.includes(`${path.sep}assets${path.sep}`)) {
          res.header('cache-control', 'public, max-age=31536000, immutable');
        } else {
          res.header('cache-control', 'no-cache');
        }
      },
    });
  }

  app.setNotFoundHandler(async (req, reply) => {
    const isApi = req.url.startsWith('/api/') || req.url === '/api';
    if (!isApi && hasWeb && (req.method === 'GET' || req.method === 'HEAD')) {
      // Static files first, then the SPA fallback.
      const rel = decodeURIComponent(req.url.split('?')[0]!).replace(/^\/+/, '');
      if (rel && !rel.includes('..')) {
        const file = path.join(webRoot, rel);
        if (file.startsWith(webRoot) && fs.existsSync(file) && fs.statSync(file).isFile()) {
          return reply.sendFile(rel);
        }
      }
      reply.header('cache-control', 'no-cache');
      return reply.type('text/html').sendFile('index.html');
    }
    return reply.code(404).send({ error: { code: 'not_found', message: 'Not found.' } });
  });

  return app;
}
