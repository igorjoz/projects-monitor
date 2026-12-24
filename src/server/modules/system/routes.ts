import fs from 'node:fs';
import { and, count, desc, eq, gte, isNotNull, min, ne } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { MONITOR_STATUSES, type MonitorStatus } from '../../../shared/constants.js';
import type { OverviewDto, SystemDto } from '../../../shared/types.js';
import type { AppContext } from '../../context.js';
import { checks, githubRepos, monitorState, projects, systemGaps } from '../../db/schema.js';
import { getKvNumber, KV } from '../../lib/kv.js';
import { listIncidents } from '../incidents/service.js';
import { loadLogoFiles, toProjectLogoDto } from '../logos/service.js';
import { displayName } from '../projects/display.js';
import { loadAggregates, toMonitorStateDto } from '../projects/repo.js';
import { countRows } from './retention.js';

/** Checks per minute are averaged over the last 10 minutes. */
const CHECK_RATE_WINDOW_MS = 10 * 60_000;

const fileSize = (p: string) => {
  try {
    return fs.statSync(p).size;
  } catch {
    return 0;
  }
};

export async function adminSystemRoutes(app: FastifyInstance, ctx: AppContext) {
  app.get('/overview', async (): Promise<OverviewDto> => {
    const now = ctx.clock.now();
    const counts = Object.fromEntries(MONITOR_STATUSES.map((s) => [s, 0])) as Record<MonitorStatus, number>;
    let total = 0;
    let archived = 0;
    for (const a of loadAggregates(ctx.db)) {
      if (a.project.stage === 'archived') {
        archived++;
        continue;
      }
      total++;
      counts[toMonitorStateDto(a.project, a.state).status]++;
    }
    const commits = ctx.db
      .select({ p: projects, g: githubRepos })
      .from(githubRepos)
      .innerJoin(projects, eq(projects.id, githubRepos.projectId))
      .where(and(isNotNull(githubRepos.lastCommitAt), isNotNull(githubRepos.lastCommitSha)))
      .orderBy(desc(githubRepos.lastCommitAt))
      .limit(5)
      .all();
    const logoFiles = loadLogoFiles(
      ctx.db,
      commits.map((c) => c.p),
    );
    return {
      counts: { ...counts, total, archived },
      activeIncidents: listIncidents(ctx.db, { status: 'active', limit: 20 }, now).items,
      recentCommits: commits.map(({ p, g }) => ({
        projectId: p.id,
        projectName: displayName(p, g),
        logoMode: p.logoMode,
        logoUrl: toProjectLogoDto(p, logoFiles).url,
        projectSlug: p.publicSlug,
        sha: g.lastCommitSha!,
        at: g.lastCommitAt!,
        message: g.lastCommitMessage ?? '',
      })),
      monitor: {
        lastTickAt: ctx.monitor.lastTickAt ?? getKvNumber(ctx.db, KV.lastTickAt),
        jobsEnabled: ctx.config.jobsEnabled,
      },
      github: {
        configured: ctx.github.configured,
        tokenExpiresAt: ctx.github.configured ? getKvNumber(ctx.db, KV.githubTokenExpiresAt) : null,
        lastAuthErrorAt: ctx.github.configured ? getKvNumber(ctx.db, KV.githubLastAuthErrorAt) : null,
      },
      smtp: { configured: Boolean(ctx.mailer) },
    };
  });

  app.get('/system', async (): Promise<SystemDto> => {
    const now = ctx.clock.now();
    // Scheduler lag: how overdue the most overdue active check is (0 when nothing is due yet).
    const oldestDue =
      ctx.db
        .select({ at: min(monitorState.nextCheckAt) })
        .from(monitorState)
        .innerJoin(projects, eq(projects.id, monitorState.projectId))
        .where(
          and(
            ne(monitorState.status, 'paused'),
            isNotNull(projects.appUrl),
            eq(projects.monitoringEnabled, true),
          ),
        )
        .get()?.at ?? null;
    const recentChecks =
      ctx.db
        .select({ n: count() })
        .from(checks)
        .where(gte(checks.checkedAt, now - CHECK_RATE_WINDOW_MS))
        .get()?.n ?? 0;
    const tables = ['projects', 'checks', 'check_rollups_hourly', 'incidents', 'notifications', 'sessions'];
    return {
      version: ctx.config.version,
      startedAt: ctx.startedAt,
      jobs: ctx.jobs.status(),
      db: {
        sizeBytes: fileSize(ctx.config.dbPath),
        walBytes: fileSize(`${ctx.config.dbPath}-wal`),
        rows: Object.fromEntries(tables.map((t) => [t, countRows(ctx.sqlite, t)])),
      },
      systemGaps: ctx.db
        .select({ startedAt: systemGaps.startedAt, endedAt: systemGaps.endedAt })
        .from(systemGaps)
        .orderBy(desc(systemGaps.startedAt))
        .limit(10)
        .all(),
      heartbeatConfigured: Boolean(ctx.config.heartbeatUrl),
      smtpConfigured: Boolean(ctx.mailer),
      githubConfigured: Boolean(ctx.config.github.token),
      monitor: {
        lastTickAt: ctx.monitor.lastTickAt ?? getKvNumber(ctx.db, KV.lastTickAt),
        tickLagMs: oldestDue === null ? null : Math.max(0, now - oldestDue),
        checksPerMinute: Math.round((recentChecks / (CHECK_RATE_WINDOW_MS / 60_000)) * 10) / 10,
        inFlight: ctx.monitor.inFlightCount,
      },
    };
  });
}
