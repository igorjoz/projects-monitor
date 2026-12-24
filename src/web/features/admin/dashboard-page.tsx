import { ERROR_KIND_LABELS, GITHUB_TOKEN_WARN_MS, type MonitorStatus } from '@shared/constants';
import { formatDuration } from '@shared/format';
import type { IncidentDto, OverviewDto } from '@shared/types';
import {
  CircleCheck,
  CircleMinus,
  CircleX,
  FolderPlus,
  GitCommitHorizontal,
  Mail,
  MailWarning,
  Search,
  TriangleAlert,
  X,
} from 'lucide-react';
import { type ReactNode, useEffect, useState } from 'react';
import { Link } from 'react-router';
import { LogoAvatar } from '@/components/logo-avatar';
import { RelativeTime } from '@/components/relative-time';
import { StatCard } from '@/components/stat-card';
import { EmptyState, ErrorState, StaleNotice } from '@/components/states';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/misc';
import { errorMessage } from '@/lib/api';
import { freshnessOf } from '@/lib/freshness';
import { useNow } from '@/lib/use-now';
import { cn } from '@/lib/utils';
import { DashboardToolbar, useDashboardFilters, useDashboardView } from './dashboard-toolbar';
import { useOverview, useProjects } from './hooks';
import { AdminProjectCard } from './project-card';
import { ProjectsTable } from './projects-table';

/** The "Not monitored" stat covers projects without a URL and paused ones. */
const NOT_MONITORED: MonitorStatus[] = ['not_monitored', 'paused'];

const sameSet = (a: readonly string[], b: readonly string[]) =>
  a.length === b.length && a.every((x) => b.includes(x));

export function DashboardPage() {
  const state = useDashboardFilters();
  const { filters } = state;
  const [view, setView] = useDashboardView();
  const overview = useOverview();
  const projects = useProjects(filters);
  const now = useNow();

  useEffect(() => {
    document.title = 'Dashboard — Project Monitor';
  }, []);

  const o = overview.data;
  const statusIs = (s: MonitorStatus[]) => sameSet(filters.status, s);
  const toggleStatus = (s: MonitorStatus[]) => state.update({ status: statusIs(s) ? [] : s });

  return (
    <div className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-8">
      <div>
        <h1 className="font-semibold text-2xl tracking-[-0.01em]">Dashboard</h1>
        <p className="mt-1 text-muted text-sm">
          {o ? `${o.counts.total} active project${o.counts.total === 1 ? '' : 's'}` : ' '}
          {o?.counts.archived ? ` · ${o.counts.archived} archived` : ''}
        </p>
      </div>

      {o ? <Banners overview={o} now={now} /> : null}

      <section aria-label="Summary" className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
        {o ? (
          <>
            <StatCard
              label="Operational"
              value={o.counts.operational}
              icon={CircleCheck}
              onClick={() => toggleStatus(['operational'])}
              active={statusIs(['operational'])}
            />
            <StatCard
              label="Degraded"
              value={o.counts.degraded}
              icon={TriangleAlert}
              onClick={() => toggleStatus(['degraded'])}
              active={statusIs(['degraded'])}
            />
            <StatCard
              label="Down"
              value={o.counts.down}
              icon={CircleX}
              onClick={() => toggleStatus(['down'])}
              active={statusIs(['down'])}
              className={o.counts.down > 0 && !statusIs(['down']) ? 'border-danger/50' : undefined}
            />
            <StatCard
              label="Not monitored"
              value={o.counts.not_monitored + o.counts.paused}
              sub={notMonitoredSub(o)}
              icon={CircleMinus}
              onClick={() => toggleStatus(NOT_MONITORED)}
              active={statusIs(NOT_MONITORED)}
            />
          </>
        ) : overview.isError ? (
          <div className="col-span-full">
            <ErrorState message={errorMessage(overview.error)} onRetry={() => overview.refetch()} />
          </div>
        ) : (
          ['a', 'b', 'c', 'd'].map((k) => <Skeleton key={k} className="h-[132px] rounded-xl" />)
        )}
      </section>

      {o ? (
        <div className="grid gap-4 lg:grid-cols-12">
          <ActiveIncidents incidents={o.activeIncidents} now={now} />
          <RecentActivity commits={o.recentCommits} />
        </div>
      ) : null}

      <section aria-labelledby="projects-heading" className="grid min-w-0 gap-4">
        <h2 id="projects-heading" className="font-semibold text-[17px]">
          Projects
          {projects.data && (state.active || filters.includeArchived) ? (
            <span className="ml-2 font-normal font-mono text-muted text-sm tnum">{projects.data.length}</span>
          ) : null}
        </h2>
        <DashboardToolbar state={state} view={view} onViewChange={setView} />

        {projects.isPending ? (
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {['a', 'b', 'c'].map((k) => (
              <Skeleton key={k} className="h-[260px] rounded-xl" />
            ))}
          </div>
        ) : projects.isError ? (
          <ErrorState message={errorMessage(projects.error)} onRetry={() => projects.refetch()} />
        ) : projects.data.length === 0 && !state.active && o?.counts.total === 0 && !o.counts.archived ? (
          <div className="rounded-xl border border-border border-dashed">
            <EmptyState
              icon={FolderPlus}
              title="No projects yet"
              hint="Add your first project to start monitoring it."
              action={
                <Button asChild>
                  <Link to="/admin/projects/new">New project</Link>
                </Button>
              }
            />
          </div>
        ) : projects.data.length === 0 ? (
          <EmptyState
            icon={Search}
            title="No matching projects"
            hint="Try a different search or filter."
            action={
              state.active ? (
                <Button variant="secondary" size="sm" onClick={state.clear}>
                  Clear filters
                </Button>
              ) : undefined
            }
          />
        ) : (
          <div className={cn('transition-opacity duration-150', projects.isPlaceholderData && 'opacity-60')}>
            {view === 'table' ? (
              <ProjectsTable projects={projects.data} />
            ) : (
              <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
                {projects.data.map((p) => (
                  <AdminProjectCard key={p.id} project={p} />
                ))}
              </div>
            )}
          </div>
        )}
      </section>
    </div>
  );
}

function notMonitoredSub(o: OverviewDto): string | undefined {
  const parts = [
    o.counts.paused ? `${o.counts.paused} paused` : null,
    o.counts.pending ? `${o.counts.pending} pending` : null,
  ].filter(Boolean);
  return parts.length ? parts.join(' · ') : undefined;
}

// ─── Banners ─────────────────────────────────────────────────────────────────

interface Banner {
  id: string;
  tone: 'warning' | 'danger';
  text: ReactNode;
}

const DISMISSED_KEY = 'pm-dismissed-banners';

function readDismissed(): string[] {
  try {
    return JSON.parse(sessionStorage.getItem(DISMISSED_KEY) ?? '[]') as string[];
  } catch {
    return [];
  }
}

/** System banners (DESIGN §10.3): the two most severe, each dismissible for the session. */
export function bannersFor(o: OverviewDto, now: number): Banner[] {
  const out: Banner[] = [];
  const tickAge = o.monitor.lastTickAt === null ? null : now - o.monitor.lastTickAt;
  if (!o.monitor.jobsEnabled) {
    out.push({
      id: 'jobs-disabled',
      tone: 'warning',
      text: 'Background jobs are disabled (JOBS_ENABLED=false). No checks are running.',
    });
  } else if (freshnessOf(tickAge) !== 'ok') {
    out.push({
      id: 'monitor-stale',
      tone: freshnessOf(tickAge) === 'danger' ? 'danger' : 'warning',
      text: `The monitor hasn't run ${tickAge === null ? 'yet' : `for ${formatDuration(tickAge)}`}. Statuses may be out of date.`,
    });
  }
  const g = o.github;
  if (g.configured) {
    const expired = g.tokenExpiresAt !== null && g.tokenExpiresAt <= now;
    if (g.lastAuthErrorAt !== null || expired) {
      out.push({
        id: 'github-token-error',
        tone: 'danger',
        text: `${expired ? 'The GitHub token has expired.' : 'GitHub rejected the token.'} GitHub data isn't updating. Create a new token and update GITHUB_TOKEN.`,
      });
    } else if (g.tokenExpiresAt !== null && g.tokenExpiresAt - now <= GITHUB_TOKEN_WARN_MS) {
      const days = Math.max(1, Math.ceil((g.tokenExpiresAt - now) / 86_400_000));
      out.push({
        id: 'github-token-expiring',
        tone: 'warning',
        text: `The GitHub token expires in ${days} day${days === 1 ? '' : 's'}. Create a new one and update GITHUB_TOKEN.`,
      });
    }
  }
  if (!o.smtp.configured) {
    out.push({
      id: 'smtp-missing',
      tone: 'warning',
      text: "SMTP isn't configured, so you won't get email alerts. Set the SMTP_* variables.",
    });
  }
  // Danger first; the original order breaks ties.
  return out
    .map((b, i) => ({ b, i }))
    .sort((x, y) => (x.b.tone === y.b.tone ? x.i - y.i : x.b.tone === 'danger' ? -1 : 1))
    .map((x) => x.b);
}

function Banners({ overview, now }: { overview: OverviewDto; now: number }) {
  const [dismissed, setDismissed] = useState(readDismissed);
  const visible = bannersFor(overview, now)
    .filter((b) => !dismissed.includes(b.id))
    .slice(0, 2);
  const dismiss = (id: string) => {
    const next = [...dismissed, id];
    setDismissed(next);
    try {
      sessionStorage.setItem(DISMISSED_KEY, JSON.stringify(next));
    } catch {
      // Storage unavailable: dismissed until reload.
    }
  };
  if (visible.length === 0) return null;
  return (
    <div className="grid gap-2">
      {visible.map((b) => (
        <StaleNotice
          key={b.id}
          tone={b.tone}
          action={
            <button
              type="button"
              onClick={() => dismiss(b.id)}
              aria-label="Dismiss"
              className="-m-1 rounded-sm p-1 text-muted hover:text-foreground"
            >
              <X className="size-4" />
            </button>
          }
        >
          {b.text}
        </StaleNotice>
      ))}
    </div>
  );
}

// ─── Panels ──────────────────────────────────────────────────────────────────

function NotificationState({ i }: { i: IncidentDto }) {
  const n = i.notifications.down;
  if (!n) return null;
  const failed = n.status === 'failed';
  const Icon = failed ? MailWarning : Mail;
  return (
    <span className={cn('inline-flex items-center gap-1', failed ? 'text-danger' : 'text-muted')}>
      <Icon className="size-3.5" aria-hidden />
      Email {n.status === 'pending' ? (n.attempts ? 'retrying' : 'queued') : n.status}
    </span>
  );
}

function ActiveIncidents({ incidents, now }: { incidents: IncidentDto[]; now: number }) {
  const any = incidents.length > 0;
  return (
    <section
      aria-labelledby="active-incidents"
      className={cn('rounded-xl border bg-surface lg:col-span-8', any ? 'border-danger/50' : 'border-border')}
    >
      <div className="flex items-center justify-between gap-2 px-5 pt-4">
        <h2 id="active-incidents" className="font-semibold text-sm">
          Active incidents
        </h2>
        <Link to="/admin/incidents" className="text-muted text-xs hover:text-foreground">
          All incidents →
        </Link>
      </div>
      {any ? (
        <ul className="divide-y divide-border px-5 pb-2">
          {incidents.map((i) => (
            <li
              key={i.id}
              className="flex flex-wrap items-start justify-between gap-x-4 gap-y-1 py-3 text-sm"
            >
              <div className="flex min-w-0 items-start gap-2">
                <CircleX className="mt-0.5 size-4 shrink-0 text-danger" aria-hidden />
                <div className="min-w-0">
                  <p>
                    <span className="font-medium text-danger">Down</span>{' '}
                    <Link to={`/admin/projects/${i.projectId}`} className="font-medium hover:underline">
                      {i.projectName}
                    </Link>{' '}
                    <span className="text-muted">
                      {ERROR_KIND_LABELS[i.causeKind]}
                      {i.causeHttpStatus ? ` · HTTP ${i.causeHttpStatus}` : ''}
                    </span>
                  </p>
                  <p className="mt-0.5 flex flex-wrap gap-x-3 text-muted text-xs">
                    <span>
                      since <RelativeTime t={i.startedAt} />
                    </span>
                    <NotificationState i={i} />
                  </p>
                </div>
              </div>
              <span className="pl-6 font-mono text-danger tnum">
                {formatDuration(Math.max(i.durationMs, now - i.startedAt))}
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="flex items-center gap-2 px-5 py-4 text-muted text-sm">
          <CircleCheck className="size-4 text-success" aria-hidden /> No active incidents
        </p>
      )}
    </section>
  );
}

function RecentActivity({ commits }: { commits: OverviewDto['recentCommits'] }) {
  return (
    <section
      aria-labelledby="recent-activity"
      className="rounded-xl border border-border bg-surface lg:col-span-4"
    >
      <h2 id="recent-activity" className="px-5 pt-4 font-semibold text-sm">
        Recent activity
      </h2>
      {commits.length ? (
        <ul className="grid gap-3 px-5 pt-3 pb-4">
          {commits.map((c) => (
            <li key={`${c.projectId}-${c.sha}`} className="flex min-w-0 items-start gap-2.5">
              <LogoAvatar name={c.projectName} seed={c.projectSlug} src={c.logoUrl} size={24} />
              <div className="min-w-0 flex-1">
                <p className="flex items-baseline justify-between gap-2 text-sm">
                  <Link
                    to={`/admin/projects/${c.projectId}`}
                    className="truncate font-medium hover:underline"
                  >
                    {c.projectName}
                  </Link>
                  <span className="shrink-0 text-muted text-xs">
                    <RelativeTime t={c.at} />
                  </span>
                </p>
                <p className="truncate text-muted text-xs" title={c.message}>
                  {c.message}
                </p>
              </div>
            </li>
          ))}
        </ul>
      ) : (
        <p className="flex items-center gap-2 px-5 py-4 text-muted text-sm">
          <GitCommitHorizontal className="size-4" aria-hidden /> No commits yet
        </p>
      )}
    </section>
  );
}
