import { type MonitorStatus, RANGES, type Range } from '@shared/constants';
import { formatCoverage, formatDuration, formatMs, formatUptime } from '@shared/format';
import type { IncidentDto, Paginated } from '@shared/types';
import { useMutation, useQuery } from '@tanstack/react-query';
import {
  ArrowLeft,
  Clock,
  Ellipsis,
  ExternalLink,
  Gauge,
  Hash,
  Loader2,
  type LucideIcon,
  Pause,
  Pencil,
  Play,
  RefreshCw,
  Timer,
  Trash2,
} from 'lucide-react';
import { type ReactNode, useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { toast } from 'sonner';
import { ResponseTimeChart } from '@/components/charts/response-time-chart';
import { Sparkline } from '@/components/charts/sparkline';
import { UptimeBar, UptimeLegend } from '@/components/charts/uptime-bar';
import { LogoAvatar } from '@/components/logo-avatar';
import { RelativeTime } from '@/components/relative-time';
import { StageBadge } from '@/components/stage-badge';
import { ErrorState } from '@/components/states';
import { HttpStatusBadge } from '@/components/status/http-status-badge';
import { StatusBadge } from '@/components/status/status-badge';
import { TechList } from '@/components/tech-badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/menu';
import { Skeleton } from '@/components/ui/misc';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { ApiError, api, errorMessage } from '@/lib/api';
import { qk } from '@/lib/query';
import { untilTime } from '@/lib/relative-time';
import { useNow, useSecondClock } from '@/lib/use-now';
import { cn } from '@/lib/utils';
import { ChecksTable } from './checks-table';
import { GithubPanel } from './github';
import {
  useCheckNow,
  useInvalidateProject,
  usePauseResume,
  useProject,
  useRecentChecks,
  useResponseTimes,
  useUptime,
} from './hooks';
import { IncidentRow } from './incident-list';

function RangeTabs({ value, onChange }: { value: Range; onChange(r: Range): void }) {
  return (
    <Tabs value={value} onValueChange={(v) => onChange(v as Range)}>
      <TabsList aria-label="Range">
        {RANGES.map((r) => (
          <TabsTrigger key={r} value={r}>
            {r}
          </TabsTrigger>
        ))}
      </TabsList>
    </Tabs>
  );
}

export function ProjectDetailsPage() {
  const id = Number(useParams().id);
  const navigate = useNavigate();
  const project = useProject(id);
  const [uptimeRange, setUptimeRange] = useState<Range>('24h');
  const [rtRange, setRtRange] = useState<Range>('24h');
  const [confirmName, setConfirmName] = useState('');
  const [deleteOpen, setDeleteOpen] = useState(false);
  // All three ranges are loaded so the header can compare them (DESIGN §10.4).
  const uptimeByRange = {
    '24h': useUptime(id, '24h'),
    '7d': useUptime(id, '7d'),
    '30d': useUptime(id, '30d'),
  } satisfies Record<Range, unknown>;
  const uptime = uptimeByRange[uptimeRange];
  const rt = useResponseTimes(id, rtRange);
  const incidents = useQuery({
    queryKey: qk.incidents({ projectId: id }),
    queryFn: () => api.get<Paginated<IncidentDto>>(`/api/admin/incidents?projectId=${id}&limit=10`),
  });
  const check = useCheckNow();
  const pauseResume = usePauseResume();
  const invalidate = useInvalidateProject();
  const del = useMutation({
    mutationFn: () => api.delete(`/api/admin/projects/${id}`),
    onSuccess: () => {
      toast.success('Project deleted');
      invalidate();
      navigate('/admin');
    },
    onError: (e) => toast.error(errorMessage(e)),
  });
  const now = useNow();
  const recent = useRecentChecks(id, project.data?.monitor.status !== 'not_monitored');

  useEffect(() => {
    if (project.data) document.title = `${project.data.displayName} — Project Monitor`;
  }, [project.data]);

  if (project.isPending) return <Skeleton className="h-96 w-full rounded-xl" />;
  if (project.isError) {
    if (project.error instanceof ApiError && project.error.status === 404) {
      return <ErrorState message="This project doesn't exist." />;
    }
    return <ErrorState message={errorMessage(project.error)} onRetry={() => project.refetch()} />;
  }
  const p = project.data;
  const m = p.monitor;
  const monitored = m.status !== 'not_monitored';
  const paused = m.status === 'paused';
  const u = uptime.data;

  return (
    <div className="grid gap-6">
      {/* On sm+ the top bar shows breadcrumbs instead (DESIGN §10.4). */}
      <Link
        to="/admin"
        className="inline-flex w-fit items-center gap-1.5 text-muted text-sm hover:text-foreground sm:hidden"
      >
        <ArrowLeft className="size-4" /> Dashboard
      </Link>

      <header
        className={cn(
          'flex flex-wrap items-start gap-4 rounded-xl border border-border bg-surface p-5 sm:p-6',
          STATUS_WASH[m.status],
        )}
      >
        <LogoAvatar name={p.displayName} seed={p.publicSlug} src={p.logo.url} size={48} />
        <div className="min-w-0 flex-1">
          <h1 className="font-semibold text-2xl tracking-[-0.01em]">{p.displayName}</h1>
          {p.appUrl ? (
            <a
              href={p.appUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="mt-0.5 inline-flex items-center gap-1 text-muted text-sm hover:text-foreground"
            >
              {p.appUrl} <ExternalLink className="size-3.5" />
            </a>
          ) : (
            <p className="mt-0.5 text-muted text-sm">No app URL — not monitored</p>
          )}
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <StatusBadge status={m.status} verifying={m.verifying} dot />
            <StageBadge stage={p.stage} />
            <span className="text-subtle text-xs">{p.isPublic ? 'Public' : 'Private'}</span>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {monitored && !paused ? (
            <Button variant="accent" onClick={() => check.mutate(id)} disabled={check.isPending}>
              {check.isPending ? <Loader2 className="animate-spin" /> : <RefreshCw />} Check now
            </Button>
          ) : null}
          <Button variant="secondary" asChild>
            <Link to={`/admin/projects/${id}/edit`}>
              <Pencil /> Edit
            </Link>
          </Button>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="icon" aria-label="More actions">
                <Ellipsis />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              {monitored ? (
                <>
                  <DropdownMenuItem
                    onSelect={() => pauseResume.mutate({ id, action: paused ? 'resume' : 'pause' })}
                    disabled={pauseResume.isPending || p.stage === 'archived'}
                  >
                    {paused ? <Play /> : <Pause />} {paused ? 'Resume monitoring' : 'Pause monitoring'}
                  </DropdownMenuItem>
                  <DropdownMenuSeparator />
                </>
              ) : null}
              <DropdownMenuItem destructive onSelect={() => setDeleteOpen(true)}>
                <Trash2 /> Delete project
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
          <AlertDialog
            open={deleteOpen}
            onOpenChange={(open) => {
              setDeleteOpen(open);
              setConfirmName('');
            }}
          >
            <AlertDialogContent
              title={`Delete ${p.displayName}?`}
              description="This permanently removes the project, its checks, incidents and history. Archive it instead to keep the history."
            >
              <div className="grid gap-1.5">
                <Label htmlFor="confirm-delete">
                  Type <span className="font-mono">{p.displayName}</span> to confirm
                </Label>
                <Input
                  id="confirm-delete"
                  value={confirmName}
                  onChange={(e) => setConfirmName(e.target.value)}
                  autoComplete="off"
                />
              </div>
              <div className="flex justify-end gap-2">
                <AlertDialogCancel asChild>
                  <Button variant="secondary">Cancel</Button>
                </AlertDialogCancel>
                <AlertDialogAction asChild>
                  <Button
                    variant="destructive"
                    onClick={() => del.mutate()}
                    disabled={confirmName.trim() !== p.displayName}
                  >
                    Delete project
                  </Button>
                </AlertDialogAction>
              </div>
            </AlertDialogContent>
          </AlertDialog>
        </div>
      </header>

      <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Fact
          icon={Clock}
          label="Last check"
          value={m.lastCheckAt ? <RelativeTime t={m.lastCheckAt} /> : '—'}
        />
        <Fact
          icon={Gauge}
          label="Response"
          value={<span className="font-mono tnum">{formatMs(m.lastResponseMs)}</span>}
          aside={
            recent.data ? (
              <Sparkline values={recent.data.map((c) => c.responseMs)} className="w-24" height={24} />
            ) : null
          }
        />
        <Fact icon={Hash} label="HTTP status" value={<HttpStatusBadge code={m.lastHttpStatus} />} />
        <NextCheckFact
          lastCheckAt={m.lastCheckAt}
          nextCheckAt={monitored && !paused ? m.nextCheckAt : null}
          intervalMs={p.monitoring.checkIntervalS * 1000}
          now={now}
        />
      </section>

      <Card>
        <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-3">
          <CardTitle>Uptime</CardTitle>
          <RangeTabs value={uptimeRange} onChange={setUptimeRange} />
        </CardHeader>
        <CardContent className="grid gap-4">
          <div className="flex flex-wrap items-baseline gap-x-6 gap-y-1">
            <span className="font-medium font-mono text-[32px] leading-10 tnum">
              {u ? (u.percent === null ? 'No data' : formatUptime(u.percent)) : '—'}
            </span>
            <span className="font-mono text-muted text-xs tnum">
              {RANGES.filter((r) => r !== uptimeRange).map((r, i) => {
                const d = uptimeByRange[r].data;
                return (
                  <span key={r}>
                    {i > 0 ? ' · ' : ''}
                    <span className="text-subtle">{r}</span> {d ? formatUptime(d.percent) : '—'}
                  </span>
                );
              })}
            </span>
            {u ? (
              <span className="text-muted text-sm">
                {u.since !== null ? (
                  <>
                    Since first check <RelativeTime t={u.since} /> ·{' '}
                  </>
                ) : null}
                Coverage {formatCoverage(u.coverage)}
                {u.downMs > 0 ? ` · down ${formatDuration(u.downMs)}` : ''}
                {u.degradedMs > 0 ? ` · degraded ${formatDuration(u.degradedMs)}` : ''}
                {u.pausedMs > 0 ? ` · paused ${formatDuration(u.pausedMs)}` : ''}
              </span>
            ) : null}
          </div>
          {uptime.isError ? (
            <ErrorState message={errorMessage(uptime.error)} onRetry={() => uptime.refetch()} />
          ) : (
            <UptimeBar data={u} />
          )}
          <UptimeLegend data={u} />
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-3">
          <div>
            <CardTitle>HTTP response time</CardTitle>
            {rt.data ? (
              <p className="mt-1 font-mono text-muted text-xs tnum">
                avg {formatMs(rt.data.summary.avgMs)} · min {formatMs(rt.data.summary.minMs)} · max{' '}
                {formatMs(rt.data.summary.maxMs)}
              </p>
            ) : null}
          </div>
          <RangeTabs value={rtRange} onChange={setRtRange} />
        </CardHeader>
        <CardContent>
          {rt.isError ? (
            <ErrorState message={errorMessage(rt.error)} onRetry={() => rt.refetch()} />
          ) : (
            <div
              className={cn(
                'transition-opacity duration-150 ease-standard',
                rt.isPlaceholderData && 'opacity-50',
              )}
              aria-busy={rt.isPlaceholderData}
            >
              <ResponseTimeChart data={rt.data} />
            </div>
          )}
          <p className="mt-2 text-subtle text-xs">
            Time to response headers, measured from the monitor's server.
          </p>
        </CardContent>
      </Card>

      <div className="grid gap-6 lg:grid-cols-[2fr_1fr]">
        <Card>
          <CardHeader>
            <CardTitle>Incidents</CardTitle>
          </CardHeader>
          <CardContent>
            {incidents.isPending ? (
              <Skeleton className="h-24" />
            ) : incidents.isError ? (
              <ErrorState message={errorMessage(incidents.error)} />
            ) : incidents.data.items.length === 0 ? (
              <p className="py-4 text-muted text-sm">No incidents recorded.</p>
            ) : (
              <ul className="divide-y divide-border">
                {incidents.data.items.map((i) => (
                  <IncidentRow key={i.id} incident={i} />
                ))}
              </ul>
            )}
          </CardContent>
        </Card>

        <div className="grid content-start gap-6">
          <Card>
            <CardHeader>
              <CardTitle>Monitoring</CardTitle>
            </CardHeader>
            <CardContent>
              <dl className="grid grid-cols-2 gap-x-4 gap-y-3 text-sm">
                <dt className="text-muted">Interval</dt>
                <dd className="font-mono tnum">{formatDuration(p.monitoring.checkIntervalS * 1000)}</dd>
                <dt className="text-muted">Timeout</dt>
                <dd className="font-mono tnum">{formatMs(p.monitoring.timeoutMs)}</dd>
                <dt className="text-muted">Degraded above</dt>
                <dd className="font-mono tnum">{formatMs(p.monitoring.degradedThresholdMs)}</dd>
                <dt className="text-muted">Down after</dt>
                <dd>
                  {p.monitoring.failureThreshold} failure{p.monitoring.failureThreshold === 1 ? '' : 's'}
                </dd>
              </dl>
            </CardContent>
          </Card>
          <GithubPanel project={p} />
          {p.technologies.length ? (
            <Card>
              <CardHeader>
                <CardTitle>Stack</CardTitle>
              </CardHeader>
              <CardContent>
                <TechList techs={p.technologies} max={30} />
              </CardContent>
            </Card>
          ) : null}
        </div>
      </div>

      {monitored ? (
        <Card>
          <CardHeader>
            <CardTitle>Recent checks</CardTitle>
          </CardHeader>
          <CardContent>
            <ChecksTable projectId={id} />
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}

/** Status wash behind the header (DESIGN §1 rule 6): status color at 6%, none when calm-neutral. */
const STATUS_WASH: Record<MonitorStatus, string> = {
  operational: 'status-wash-success',
  degraded: 'status-wash-warning',
  down: 'status-wash-danger',
  pending: 'status-wash-info',
  paused: '',
  not_monitored: '',
};

function Fact({
  icon: Icon,
  label,
  value,
  aside,
  footer,
}: {
  icon: LucideIcon;
  label: string;
  value: ReactNode;
  aside?: ReactNode;
  footer?: ReactNode;
}) {
  return (
    <div className="relative overflow-hidden rounded-lg border border-border bg-surface px-4 py-3">
      <div className="flex items-center gap-1.5 text-muted text-xs">
        <Icon className="size-3.5 text-subtle" aria-hidden />
        {label}
      </div>
      <div className="mt-1 flex min-h-7 items-center justify-between gap-3 text-sm">
        <div className="min-w-0">{value}</div>
        {aside}
      </div>
      {footer}
    </div>
  );
}

/** Countdown to the next scheduled check with a thin progress track along the card's bottom edge. */
function NextCheckFact({
  lastCheckAt,
  nextCheckAt,
  intervalMs,
  now,
}: {
  lastCheckAt: number | null;
  nextCheckAt: number | null;
  intervalMs: number;
  now: number;
}) {
  const clock = useSecondClock(nextCheckAt !== null);
  const t = Math.max(now, clock);
  if (nextCheckAt === null) return <Fact icon={Timer} label="Next check" value="—" />;
  const span = lastCheckAt !== null && nextCheckAt > lastCheckAt ? nextCheckAt - lastCheckAt : intervalMs;
  const progress = Math.min(1, Math.max(0, 1 - (nextCheckAt - t) / span));
  return (
    <Fact
      icon={Timer}
      label="Next check"
      value={<span className="tnum">{untilTime(nextCheckAt, t)}</span>}
      footer={
        <div
          className="absolute inset-x-0 bottom-0 h-0.5 bg-surface-raised"
          role="progressbar"
          aria-label="Time until the next check"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(progress * 100)}
        >
          <div className="h-full bg-primary/70" style={{ width: `${progress * 100}%` }} />
        </div>
      }
    />
  );
}
