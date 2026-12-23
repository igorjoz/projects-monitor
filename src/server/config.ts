import path from 'node:path';
import { z } from 'zod';

const bool = z.enum(['true', 'false', '1', '0']).transform((v) => v === 'true' || v === '1');

const emptyToUndefined = (v: unknown) => (typeof v === 'string' && v.trim() === '' ? undefined : v);
const optStr = z.preprocess(emptyToUndefined, z.string().optional());

const envSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('production'),
    PORT: z.coerce.number().int().min(1).max(65535).default(3000),
    HOST: z.string().default('0.0.0.0'),
    APP_ORIGIN: z
      .string({ error: 'APP_ORIGIN is required, e.g. https://monitor.igorjoz.com' })
      .url('APP_ORIGIN must be an absolute URL, e.g. https://monitor.igorjoz.com')
      .transform((v) => new URL(v).origin),
    DATA_DIR: z.string().default('/data'),
    TRUST_PROXY: z.string().default('127.0.0.1'),
    SESSION_IDLE_DAYS: z.coerce.number().positive().max(365).default(7),
    SESSION_ABSOLUTE_DAYS: z.coerce.number().positive().max(365).default(30),
    GITHUB_TOKEN: optStr,
    GITHUB_SYNC_CRON: z.string().default('*/15 * * * *'),
    SMTP_HOST: optStr,
    SMTP_PORT: z.coerce.number().int().min(1).max(65535).default(587),
    SMTP_SECURE: bool.default(false),
    SMTP_USER: optStr,
    SMTP_PASS: optStr,
    MAIL_FROM: optStr,
    ALERT_TO: optStr,
    HEARTBEAT_URL: z.preprocess(emptyToUndefined, z.string().url().optional()),
    MONITOR_CONCURRENCY: z.coerce.number().int().min(1).max(64).default(8),
    ALLOW_PRIVATE_TARGETS: bool.default(false),
    JOBS_ENABLED: bool.default(true),
    LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
    GIT_SHA: z.string().default('dev'),
  })
  .superRefine((env, ctx) => {
    if (env.NODE_ENV === 'production' && env.ALLOW_PRIVATE_TARGETS) {
      ctx.addIssue({
        code: 'custom',
        path: ['ALLOW_PRIVATE_TARGETS'],
        message: 'ALLOW_PRIVATE_TARGETS must not be enabled in production.',
      });
    }
    if (env.SMTP_HOST && (!env.MAIL_FROM || !env.ALERT_TO)) {
      ctx.addIssue({
        code: 'custom',
        path: ['SMTP_HOST'],
        message: 'MAIL_FROM and ALERT_TO are required when SMTP_HOST is set.',
      });
    }
  });

export type Env = z.infer<typeof envSchema>;

export interface Config {
  env: Env['NODE_ENV'];
  isProd: boolean;
  port: number;
  host: string;
  appOrigin: string;
  dataDir: string;
  dbPath: string;
  uploadsDir: string;
  backupsDir: string;
  trustProxy: string;
  session: { idleMs: number; absoluteMs: number; cookieName: string; secureCookie: boolean };
  github: { token: string | undefined; syncCron: string };
  smtp:
    | {
        host: string;
        port: number;
        secure: boolean;
        user: string | undefined;
        pass: string | undefined;
        from: string;
        to: string[];
      }
    | undefined;
  heartbeatUrl: string | undefined;
  monitorConcurrency: number;
  allowPrivateTargets: boolean;
  jobsEnabled: boolean;
  logLevel: Env['LOG_LEVEL'];
  version: string;
}

export class ConfigError extends Error {}

const DAY = 86_400_000;

/** Parses and validates the environment. Error messages never contain values. */
export function loadConfig(source: NodeJS.ProcessEnv = process.env): Config {
  const parsed = envSchema.safeParse(source);
  if (!parsed.success) {
    const lines = parsed.error.issues.map((i) => `  - ${i.path.join('.') || 'env'}: ${i.message}`);
    throw new ConfigError(`Invalid configuration:\n${lines.join('\n')}`);
  }
  const e = parsed.data;
  const isProd = e.NODE_ENV === 'production';
  const secureCookie = e.APP_ORIGIN.startsWith('https://');
  const dataDir = path.resolve(e.DATA_DIR);
  return {
    env: e.NODE_ENV,
    isProd,
    port: e.PORT,
    host: e.HOST,
    appOrigin: e.APP_ORIGIN,
    dataDir,
    dbPath: path.join(dataDir, 'monitor.db'),
    uploadsDir: path.join(dataDir, 'uploads'),
    backupsDir: path.join(dataDir, 'backups'),
    trustProxy: e.TRUST_PROXY,
    session: {
      idleMs: e.SESSION_IDLE_DAYS * DAY,
      absoluteMs: e.SESSION_ABSOLUTE_DAYS * DAY,
      // __Host- prefix requires Secure, Path=/ and no Domain, so only over HTTPS.
      cookieName: secureCookie ? '__Host-pm_session' : 'pm_session',
      secureCookie,
    },
    github: { token: e.GITHUB_TOKEN, syncCron: e.GITHUB_SYNC_CRON },
    smtp: e.SMTP_HOST
      ? {
          host: e.SMTP_HOST,
          port: e.SMTP_PORT,
          secure: e.SMTP_SECURE,
          user: e.SMTP_USER,
          pass: e.SMTP_PASS,
          from: e.MAIL_FROM!,
          to: e
            .ALERT_TO!.split(',')
            .map((s) => s.trim())
            .filter(Boolean),
        }
      : undefined,
    heartbeatUrl: e.HEARTBEAT_URL,
    monitorConcurrency: e.MONITOR_CONCURRENCY,
    allowPrivateTargets: e.ALLOW_PRIVATE_TARGETS,
    jobsEnabled: e.JOBS_ENABLED,
    logLevel: e.LOG_LEVEL,
    version: e.GIT_SHA,
  };
}
