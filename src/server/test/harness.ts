// Test harness: in-memory DB, manual clock, fake mailer, injected checker.
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../app.js';
import { hashPassword } from '../auth/password.js';
import { loadConfig } from '../config.js';
import { type AppContext, type ContextOptions, createContext } from '../context.js';
import { adminUsers } from '../db/schema.js';
import { ManualClock } from '../lib/time.js';
import { createLogger } from '../logger.js';
import type { Mailer, MailMessage } from '../modules/notifications/mailer.js';

export const ORIGIN = 'https://monitor.test';
export const T0 = Date.UTC(2026, 11, 1, 12, 0, 0);

export class FakeMailer implements Mailer {
  sent: MailMessage[] = [];
  failWith: Error | null = null;
  async send(msg: MailMessage) {
    if (this.failWith) throw this.failWith;
    this.sent.push(msg);
  }
}

export interface Harness {
  ctx: AppContext;
  app: FastifyInstance;
  clock: ManualClock;
  mailer: FakeMailer;
  close(): Promise<void>;
}

export function testConfig(env: Record<string, string> = {}) {
  return loadConfig({
    NODE_ENV: 'test',
    APP_ORIGIN: ORIGIN,
    DATA_DIR: '/tmp/pm-test-unused',
    LOG_LEVEL: 'silent',
    JOBS_ENABLED: 'false',
    ...env,
  });
}

export async function createHarness(
  opts: { env?: Record<string, string>; smtp?: boolean } & Omit<ContextOptions, 'clock' | 'mailer'> = {},
): Promise<Harness> {
  const clock = new ManualClock(T0);
  const mailer = new FakeMailer();
  const config = testConfig(opts.env);
  const { ctx, close } = createContext(config, {
    ...opts,
    clock,
    mailer: opts.smtp === false ? null : mailer,
    dbFile: opts.dbFile ?? ':memory:',
    // Background favicon fetches would hit the network; logo tests enable them explicitly.
    faviconAutoFetch: opts.faviconAutoFetch ?? false,
    log: createLogger('silent'),
  });
  const app = await buildApp(ctx, { logRequests: false, webRoot: '/nonexistent' });
  return {
    ctx,
    app,
    clock,
    mailer,
    async close() {
      await ctx.github.idle();
      await ctx.logos.idle();
      await app.close();
      close();
    },
  };
}

export async function createAdmin(h: Harness, username = 'igor', password = 'correct horse battery') {
  const now = h.clock.now();
  h.ctx.db
    .insert(adminUsers)
    .values({ username, passwordHash: await hashPassword(password), passwordChangedAt: now, createdAt: now })
    .run();
  return { username, password };
}

export interface AuthSession {
  cookie: string;
  csrf: string;
  headers: Record<string, string>;
}

/** Logs in and returns headers for authenticated, CSRF-protected requests. */
export async function login(
  h: Harness,
  username = 'igor',
  password = 'correct horse battery',
): Promise<AuthSession> {
  const res = await h.app.inject({
    method: 'POST',
    url: '/api/auth/login',
    headers: { origin: ORIGIN },
    payload: { username, password },
  });
  if (res.statusCode !== 200) throw new Error(`login failed: ${res.statusCode} ${res.body}`);
  const setCookie = res.headers['set-cookie'];
  const raw = Array.isArray(setCookie) ? setCookie[0]! : setCookie!;
  const cookie = raw.split(';')[0]!;
  const csrf = res.json().csrfToken as string;
  return { cookie, csrf, headers: { cookie, origin: ORIGIN, 'x-csrf-token': csrf } };
}

export async function adminHarness(opts: Parameters<typeof createHarness>[0] = {}) {
  const h = await createHarness(opts);
  await createAdmin(h);
  const auth = await login(h);
  return { ...h, auth };
}
