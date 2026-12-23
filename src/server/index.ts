// Entry point: config → db → migrations → recovery → app → jobs → listen (ROADMAP §2.4).
import { buildApp } from './app.js';
import { ConfigError, loadConfig } from './config.js';
import { createContext } from './context.js';
import { registerJobs } from './jobs/register.js';
import { createLogger } from './logger.js';
import { startWatchdog } from './modules/system/health.js';

async function main() {
  let config: ReturnType<typeof loadConfig>;
  try {
    config = loadConfig();
  } catch (err) {
    if (err instanceof ConfigError) {
      console.error(err.message);
      process.exit(1);
    }
    throw err;
  }
  const log = createLogger(config.logLevel);
  const { ctx, close } = createContext(config, { log });

  const gap = ctx.monitor.recoverOnStartup();
  if (gap) log.info({ gapS: Math.round((gap.endedAt - gap.startedAt) / 1000) }, 'recovered after downtime');

  const app = await buildApp(ctx);
  registerJobs(ctx);
  if (config.jobsEnabled) ctx.jobs.start();
  const stopWatchdog = startWatchdog(ctx);

  let shuttingDown = false;
  const shutdown = async (signal: string) => {
    if (shuttingDown) return;
    shuttingDown = true;
    log.info({ signal }, 'shutting down');
    stopWatchdog();
    await ctx.jobs.stop(10_000);
    await Promise.race([
      Promise.all([ctx.github.idle(), ctx.logos.idle()]),
      new Promise((r) => setTimeout(r, 5_000)),
    ]);
    await app.close();
    close();
    process.exit(0);
  };
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('unhandledRejection', (reason) => {
    log.fatal({ err: { message: String((reason as Error)?.message ?? reason) } }, 'unhandled rejection');
    process.exit(1);
  });
  process.on('uncaughtException', (err) => {
    log.fatal({ err: { message: err.message } }, 'uncaught exception');
    process.exit(1);
  });

  await app.listen({ port: config.port, host: config.host });
  log.info({ port: config.port, version: config.version }, 'project monitor started');
}

void main().catch((err) => {
  createLogger('error').fatal({ err: { message: String(err?.message ?? err) } }, 'startup failed');
  process.exit(1);
});
