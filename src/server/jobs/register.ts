import type { AppContext } from '../context.js';
import { runRollups } from '../modules/monitoring/rollup.js';
import { sendHeartbeat } from '../modules/system/health.js';
import { runRetention } from '../modules/system/retention.js';

/** Registers all background jobs (ROADMAP §2.3). */
export function registerJobs(ctx: AppContext) {
  const { jobs } = ctx;
  // The monitor tick only launches due checks; it does not wait for them, so ticks stay short.
  jobs.register('monitor', '*/15 * * * * *', () => {
    ctx.monitor.tick();
  });
  jobs.register('outbox', '*/30 * * * * *', async () => {
    await ctx.outbox.processDue();
  });
  jobs.register('rollup', '2 * * * *', () => {
    const written = runRollups(ctx.db, ctx.clock.now());
    if (written) ctx.log.info({ hours: written }, 'rollups written');
  });
  jobs.register('retention', '15 3 * * *', async () => {
    const res = await runRetention(ctx.db, ctx.sqlite, ctx.sessions, ctx.clock.now(), ctx.config.uploadsDir);
    ctx.log.info(res, 'retention finished');
  });
  if (ctx.github.configured) {
    jobs.register('github', ctx.config.github.syncCron, async () => {
      const res = await ctx.github.syncAll();
      if (!res.skipped) ctx.log.info(res, 'github sync finished');
    });
  }
  if (ctx.config.heartbeatUrl) {
    jobs.register('heartbeat', '0 * * * * *', () => sendHeartbeat(ctx));
  }
}
