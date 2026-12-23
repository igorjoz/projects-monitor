import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type { AppContext } from '../context.js';
import { AppError } from '../lib/errors.js';
import { assertCsrfToken, assertSameOrigin, isMutating } from './csrf.js';
import type { ValidSession } from './sessions.js';

declare module 'fastify' {
  interface FastifyRequest {
    admin: ValidSession | null;
  }
}

export function setSessionCookie(
  ctx: AppContext,
  reply: FastifyReply,
  token: string,
  absoluteExpiresAt: number,
) {
  const maxAge = Math.max(0, Math.floor((absoluteExpiresAt - ctx.clock.now()) / 1000));
  reply.setCookie(ctx.config.session.cookieName, token, {
    httpOnly: true,
    secure: ctx.config.session.secureCookie,
    sameSite: 'strict',
    path: '/',
    maxAge,
  });
}

export function clearSessionCookie(ctx: AppContext, reply: FastifyReply) {
  reply.clearCookie(ctx.config.session.cookieName, {
    httpOnly: true,
    secure: ctx.config.session.secureCookie,
    sameSite: 'strict',
    path: '/',
  });
}

/** Resolves `request.admin` from the session cookie on every request. */
export function registerSessionHook(app: FastifyInstance, ctx: AppContext) {
  app.decorateRequest('admin', null);
  app.addHook('onRequest', async (req, reply) => {
    req.admin = null;
    const token = req.cookies[ctx.config.session.cookieName];
    if (!token) return;
    const session = ctx.sessions.validate(token, ctx.clock.now());
    if (session) req.admin = session;
    else clearSessionCookie(ctx, reply);
  });
}

export const unauthenticated = () => new AppError(401, 'unauthenticated', 'Sign in to continue.');

/** preHandler for the whole /api/admin scope: session required, CSRF on mutations. */
export function adminGuard(ctx: AppContext) {
  return async (req: FastifyRequest) => {
    if (!req.admin) throw unauthenticated();
    if (isMutating(req.method)) {
      assertSameOrigin(req, ctx.config.appOrigin);
      assertCsrfToken(req, req.admin.csrfToken);
    }
  };
}

/** Session + CSRF for individual mutating routes outside /api/admin (logout, password). */
export function requireAdminMutation(ctx: AppContext) {
  return adminGuard(ctx);
}
