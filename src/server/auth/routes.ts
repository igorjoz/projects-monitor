import { eq } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import type { SessionInfo } from '../../shared/schemas/auth.js';
import { loginBody, passwordChangeBody } from '../../shared/schemas/auth.js';
import type { AppContext } from '../context.js';
import { adminUsers } from '../db/schema.js';
import { AppError } from '../lib/errors.js';
import { parse } from '../lib/http.js';
import { assertSameOrigin } from './csrf.js';
import { hashPassword, needsRehash, verifyDummy, verifyPassword } from './password.js';
import { clearSessionCookie, requireAdminMutation, setSessionCookie } from './plugin.js';

const AUTH_RATE_LIMIT = { rateLimit: { max: 60, timeWindow: '1 minute' } };

export async function authRoutes(app: FastifyInstance, ctx: AppContext) {
  app.post('/login', { config: AUTH_RATE_LIMIT }, async (req, reply) => {
    assertSameOrigin(req, ctx.config.appOrigin);
    const now = ctx.clock.now();
    const wait = ctx.loginLimiter.retryAfter(req.ip, now);
    if (wait > 0) {
      const minutes = Math.max(1, Math.ceil(wait / 60_000));
      reply.header('retry-after', Math.ceil(wait / 1000));
      throw new AppError(
        429,
        'too_many_requests',
        `Too many attempts. Try again in ${minutes} minute${minutes === 1 ? '' : 's'}.`,
      );
    }
    const body = parse(loginBody, req.body);
    const user = ctx.db.select().from(adminUsers).where(eq(adminUsers.username, body.username)).get();
    const ok = user
      ? await verifyPassword(user.passwordHash, body.password)
      : await verifyDummy(body.password);
    if (!user || !ok) {
      if (!user && !ctx.db.select({ id: adminUsers.id }).from(adminUsers).limit(1).get()) {
        req.log.warn('login attempted but no admin account exists; run `cli admin:create`');
      }
      if (ctx.loginLimiter.recordFailure(req.ip, now)) {
        req.log.warn('global login lock engaged after repeated failures');
      }
      throw new AppError(401, 'invalid_credentials', 'Incorrect username or password.');
    }
    ctx.loginLimiter.recordSuccess(req.ip);
    if (needsRehash(user.passwordHash)) {
      ctx.db
        .update(adminUsers)
        .set({ passwordHash: await hashPassword(body.password) })
        .where(eq(adminUsers.id, user.id))
        .run();
    }
    // Rotate: never reuse a pre-existing session (session fixation).
    if (req.admin) ctx.sessions.revoke(req.admin.idHash);
    const session = ctx.sessions.create(user.id, now, {
      ip: req.ip,
      userAgent: req.headers['user-agent'],
    });
    setSessionCookie(ctx, reply, session.token, session.absoluteExpiresAt);
    reply.header('cache-control', 'no-store');
    return { user: { username: user.username }, csrfToken: session.csrfToken };
  });

  app.post('/logout', { preHandler: requireAdminMutation(ctx) }, async (req, reply) => {
    if (req.admin) ctx.sessions.revoke(req.admin.idHash);
    clearSessionCookie(ctx, reply);
    return reply.code(204).send();
  });

  app.get('/session', async (req, reply): Promise<SessionInfo> => {
    reply.header('cache-control', 'no-store');
    if (!req.admin) return { authenticated: false };
    return { authenticated: true, user: { username: req.admin.username }, csrfToken: req.admin.csrfToken };
  });

  app.post('/password', { preHandler: requireAdminMutation(ctx) }, async (req, reply) => {
    const admin = req.admin!;
    const body = parse(passwordChangeBody, req.body);
    const user = ctx.db.select().from(adminUsers).where(eq(adminUsers.id, admin.userId)).get();
    if (!user || !(await verifyPassword(user.passwordHash, body.currentPassword))) {
      throw new AppError(400, 'validation_error', 'Current password is incorrect.', {
        currentPassword: 'Current password is incorrect.',
      });
    }
    const now = ctx.clock.now();
    ctx.db
      .update(adminUsers)
      .set({ passwordHash: await hashPassword(body.newPassword), passwordChangedAt: now })
      .where(eq(adminUsers.id, user.id))
      .run();
    ctx.sessions.revokeAllForUser(user.id, admin.idHash);
    return reply.code(204).send();
  });
}
