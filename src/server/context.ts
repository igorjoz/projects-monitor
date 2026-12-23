import { LoginLimiter } from './auth/login-limiter.js';
import { SessionStore } from './auth/sessions.js';
import type { Config } from './config.js';
import { type Db, openDatabase, type Sqlite } from './db/client.js';
import { runMigrations } from './db/migrate.js';
import { JobRunner } from './jobs/runner.js';
import type { Resolver } from './lib/safe-fetch.js';
import { type Clock, systemClock } from './lib/time.js';
import { createLogger, type Logger } from './logger.js';
import { GithubService } from './modules/github/sync.js';
import { LogoService } from './modules/logos/service.js';
import type { performCheck } from './modules/monitoring/checker.js';
import { MonitorService } from './modules/monitoring/service.js';
import { createSmtpMailer, type Mailer } from './modules/notifications/mailer.js';
import { Outbox } from './modules/notifications/outbox.js';

/** Everything route handlers and jobs need. Built once at startup; tests build their own. */
export interface AppContext {
  config: Config;
  db: Db;
  sqlite: Sqlite;
  clock: Clock;
  log: Logger;
  startedAt: number;
  sessions: SessionStore;
  loginLimiter: LoginLimiter;
  jobs: JobRunner;
  mailer: Mailer | null;
  outbox: Outbox;
  monitor: MonitorService;
  github: GithubService;
  logos: LogoService;
  resolver?: Resolver;
}

export interface ContextOptions {
  clock?: Clock;
  log?: Logger;
  /** Overrides the SMTP mailer (tests). `null` = no mailer. */
  mailer?: Mailer | null;
  resolver?: Resolver;
  check?: typeof performCheck;
  /** Octokit `request.fetch` override (tests serve GitHub fixtures through it). */
  githubFetch?: typeof fetch;
  /** Delay between projects in the scheduled GitHub run (default 250 ms). */
  githubDelayMs?: number;
  /** Fetch favicons in the background when an app URL is set (default true; tests turn it off). */
  faviconAutoFetch?: boolean;
  /** Overrides config.dbPath, e.g. ':memory:'. */
  dbFile?: string;
}

export function createContext(config: Config, opts: ContextOptions = {}): { ctx: AppContext; close(): void } {
  const clock = opts.clock ?? systemClock;
  const log = opts.log ?? createLogger(config.logLevel);
  const handle = openDatabase(opts.dbFile ?? config.dbPath);
  runMigrations(handle.db, clock.now());
  const mailer = opts.mailer !== undefined ? opts.mailer : createSmtpMailer(config);
  const ctx: AppContext = {
    config,
    db: handle.db,
    sqlite: handle.sqlite,
    clock,
    log,
    startedAt: clock.now(),
    sessions: new SessionStore(handle.db, config.session),
    loginLimiter: new LoginLimiter(),
    jobs: new JobRunner(log, clock),
    mailer,
    outbox: new Outbox(handle.db, mailer, config, clock, log),
    monitor: new MonitorService({
      db: handle.db,
      clock,
      log,
      concurrency: config.monitorConcurrency,
      allowPrivateTargets: config.allowPrivateTargets,
      smtpConfigured: Boolean(mailer),
      resolver: opts.resolver,
      check: opts.check,
    }),
    github: new GithubService({
      db: handle.db,
      clock,
      log,
      token: config.github.token,
      fetch: opts.githubFetch,
      delayMs: opts.githubDelayMs,
    }),
    logos: new LogoService({
      db: handle.db,
      clock,
      log,
      uploadsDir: config.uploadsDir,
      allowPrivateTargets: config.allowPrivateTargets,
      resolver: opts.resolver,
      autoFetch: opts.faviconAutoFetch ?? true,
    }),
    resolver: opts.resolver,
  };
  return { ctx, close: () => handle.close() };
}
