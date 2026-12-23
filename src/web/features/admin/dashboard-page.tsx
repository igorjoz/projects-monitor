import { GITHUB_TOKEN_WARN_MS, type MonitorStatus } from '@shared/constants';
import { formatDuration } from '@shared/format';
import {
  CircleAlert,
  CircleCheck,
  CirclePause,
  CircleX,
  FolderPlus,
  Search,
  TriangleAlert,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router';
import { RelativeTime } from '@/components/relative-time';
import { StatCard } from '@/components/stat-card';
import { EmptyState, ErrorState, StaleNotice } from '@/components/states';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Skeleton } from '@/components/ui/misc';
import { Switch } from '@/components/ui/switch';
import { errorMessage } from '@/lib/api';
import { useNow } from '@/lib/use-now';
import { useOverview, useProjects } from './hooks';
import { AdminProjectCard } from './project-card';

export function DashboardPage() {
  const [includeArchived, setIncludeArchived] = useState(false);
  const [statusFilter, setStatusFilter] = useState<MonitorStatus | null>(null);
  const [q, setQ] = useState('');
  const overview = useOverview();
  const projects = useProjects(includeArchived);
  const now = useNow();

  useEffect(() => {
    document.title = 'Dashboard — Project Monitor';
  }, []);

  const filtered = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return (projects.data ?? []).filter(
      (p) =>
        (!statusFilter || p.monitor.status === statusFilter) &&
        (!needle ||
          p.displayName.toLowerCase().includes(needle) ||
          (p.appUrl ?? '').toLowerCase().includes(needle) ||
          p.technologies.some((t) => t.name.toLowerCase().includes(needle))),
    );
  }, [projects.data, statusFilter, q]);

  const o = overview.data;
  const toggle = (s: MonitorStatus) => setStatusFilter((cur) => (cur === s ? null : s));
  const tickAge = o?.monitor.lastTickAt ? now - o.monitor.lastTickAt : null;

  return (
    <div className="grid gap-8">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-semibold text-2xl tracking-[-0.01em]">Dashboard</h1>
          <p className="mt-1 text-muted text-sm">
            {o ? `${o.counts.total} active project${o.counts.total === 1 ? '' : 's'}` : ' '}
            {o?.counts.archived ? ` · ${o.counts.archived} archived` : ''}
          </p>
        </div>
      </div>

      {o && !o.monitor.jobsEnabled ? (
        <StaleNotice>Background jobs are disabled (JOBS_ENABLED=false). No checks are running.</StaleNotice>
      ) : o && (tickAge === null || tickAge > 90_000) ? (
        <StaleNotice tone="danger">
          The monitor hasn't run {tickAge === null ? 'yet' : `for ${formatDuration(tickAge)}`}. Statuses may
          be out of date.
        </StaleNotice>
      ) : null}
      {o ? <GithubTokenBanner github={o.github} now={now} /> : null}
      {o && !o.smtp.configured ? (
        <StaleNotice>
          SMTP isn't configured, so you won't get email alerts. Set the SMTP_* variables.
        </StaleNotice>
      ) : null}

      <section aria-label="Summary" className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
        {o ? (
          <>
            <StatCard
              label="Operational"
              value={o.counts.operational}
              icon={CircleCheck}
              onClick={() => toggle('operational')}
              active={statusFilter === 'operational'}
            />
            <StatCard
              label="Degraded"
              value={o.counts.degraded}
              icon={TriangleAlert}
              onClick={() => toggle('degraded')}
              active={statusFilter === 'degraded'}
            />
            <StatCard
              label="Down"
              value={o.counts.down}
              icon={CircleX}
              onClick={() => toggle('down')}
              active={statusFilter === 'down'}
              className={o.counts.down > 0 ? 'border-danger/50' : undefined}
            />
            <StatCard
              label="Paused / pending"
              value={o.counts.paused + o.counts.pending}
              sub={o.counts.not_monitored ? `${o.counts.not_monitored} not monitored` : undefined}
              icon={CirclePause}
              onClick={() => toggle('paused')}
              active={statusFilter === 'paused'}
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

      {o && o.activeIncidents.length > 0 ? (
        <section aria-labelledby="active-incidents" className="rounded-xl border border-danger/50 bg-surface">
          <h2 id="active-incidents" className="flex items-center gap-2 px-5 pt-4 font-semibold text-sm">
            <CircleAlert className="size-4 text-danger" aria-hidden /> Active incidents
          </h2>
          <ul className="divide-y divide-border px-5 pb-2">
            {o.activeIncidents.map((i) => (
              <li key={i.id} className="flex flex-wrap items-center justify-between gap-2 py-3 text-sm">
                <Link to={`/admin/projects/${i.projectId}`} className="font-medium hover:underline">
                  {i.projectName}
                </Link>
                <span className="text-muted">
                  Down for <span className="font-mono tnum">{formatDuration(i.durationMs)}</span> · since{' '}
                  <RelativeTime t={i.startedAt} />
                </span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <section aria-labelledby="projects-heading" className="grid gap-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 id="projects-heading" className="font-semibold text-[17px]">
            Projects
            {statusFilter ? (
              <button
                type="button"
                onClick={() => setStatusFilter(null)}
                className="ml-2 font-normal text-muted text-sm hover:text-foreground"
              >
                · {statusFilter.replace('_', ' ')} ✕
              </button>
            ) : null}
          </h2>
          <div className="flex items-center gap-4">
            <div className="relative">
              <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-subtle" />
              <Input
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder="Search projects"
                aria-label="Search projects"
                className="h-9 w-56 pl-8"
              />
            </div>
            <div className="flex items-center gap-2">
              <Switch id="include-archived" checked={includeArchived} onCheckedChange={setIncludeArchived} />
              <Label htmlFor="include-archived" className="text-muted">
                Archived
              </Label>
            </div>
          </div>
        </div>

        {projects.isPending ? (
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {['a', 'b', 'c'].map((k) => (
              <Skeleton key={k} className="h-[260px] rounded-xl" />
            ))}
          </div>
        ) : projects.isError ? (
          <ErrorState message={errorMessage(projects.error)} onRetry={() => projects.refetch()} />
        ) : projects.data.length === 0 ? (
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
        ) : filtered.length === 0 ? (
          <EmptyState icon={Search} title="No matching projects" hint="Try a different search or filter." />
        ) : (
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {filtered.map((p) => (
              <AdminProjectCard key={p.id} project={p} />
            ))}
          </div>
        )}
      </section>
    </div>
  );
}

/** GitHub token problems (ROADMAP §10.1): an error when rejected or expired, a warning 14 days ahead. */
function GithubTokenBanner({
  github: g,
  now,
}: {
  github: { configured: boolean; tokenExpiresAt: number | null; lastAuthErrorAt: number | null };
  now: number;
}) {
  if (!g.configured) return null;
  if (g.lastAuthErrorAt !== null || (g.tokenExpiresAt !== null && g.tokenExpiresAt <= now)) {
    return (
      <StaleNotice tone="danger">
        {g.tokenExpiresAt !== null && g.tokenExpiresAt <= now
          ? 'The GitHub token has expired.'
          : 'GitHub rejected the token.'}{' '}
        GitHub data isn't updating. Create a new token and update GITHUB_TOKEN.
      </StaleNotice>
    );
  }
  if (g.tokenExpiresAt !== null && g.tokenExpiresAt - now <= GITHUB_TOKEN_WARN_MS) {
    const days = Math.max(1, Math.ceil((g.tokenExpiresAt - now) / 86_400_000));
    return (
      <StaleNotice>
        The GitHub token expires in {days} day{days === 1 ? '' : 's'}. Create a new one and update
        GITHUB_TOKEN.
      </StaleNotice>
    );
  }
  return null;
}
