import type { AppContext } from '../../context.js';

export const HEALTHY_TICK_AGE_MS = 90_000;
export const WATCHDOG_STALE_MS = 5 * 60_000;

/** Age of the monitor loop: since the last tick, or since start if no tick happened yet. */
export function tickAgeMs(ctx: AppContext): number {
  const now = ctx.clock.now();
  const last = Math.max(ctx.monitor.lastTickAt ?? 0, ctx.startedAt);
  return now - last;
}

export function healthStatus(ctx: AppContext) {
  let db = false;
  try {
    ctx.sqlite.prepare('SELECT 1').get();
    db = true;
  } catch {
    db = false;
  }
  const age = tickAgeMs(ctx);
  const monitorOk = !ctx.config.jobsEnabled || age < HEALTHY_TICK_AGE_MS;
  return {
    status: db && monitorOk ? ('ok' as const) : ('degraded' as const),
    db,
    lastTickAgeS: Math.round(age / 1000),
  };
}

/**
 * Exits the process when the monitor loop has been stale for 5 minutes, so Docker restarts it.
 * Uses its own timer, independent of node-cron.
 */
export function startWatchdog(ctx: AppContext, exit: (code: number) => void = (c) => process.exit(c)) {
  if (!ctx.config.jobsEnabled) return () => {};
  const timer = setInterval(() => {
    const age = tickAgeMs(ctx);
    if (age > WATCHDOG_STALE_MS) {
      ctx.log.fatal({ lastTickAgeS: Math.round(age / 1000) }, 'monitor loop stale; exiting for restart');
      exit(1);
    }
  }, 60_000);
  timer.unref();
  return () => clearInterval(timer);
}

/** Pings the optional external dead-man's switch while the monitor loop is healthy. */
export async function sendHeartbeat(ctx: AppContext) {
  const url = ctx.config.heartbeatUrl;
  if (!url || tickAgeMs(ctx) >= HEALTHY_TICK_AGE_MS) return;
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(5000) });
    await res.body?.cancel();
    if (!res.ok) ctx.log.warn({ status: res.status }, 'heartbeat ping returned an error status');
  } catch {
    ctx.log.warn('heartbeat ping failed');
  }
}
