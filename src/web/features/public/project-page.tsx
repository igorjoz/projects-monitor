import type { Range } from '@shared/constants';
import { formatCoverage, formatMs, formatUptime } from '@shared/format';
import { hostnameOf } from '@shared/url';
import { ArrowLeft, ArrowUpRight, FileQuestion } from 'lucide-react';
import { type ReactNode, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router';
import { ResponseTimeChart } from '@/components/charts/response-time-chart';
import { UptimeBar, UptimeLegend } from '@/components/charts/uptime-bar';
import { PublicLogo, UNNAMED } from '@/components/public-project-card';
import { RangeTabs } from '@/components/range-tabs';
import { RelativeTime } from '@/components/relative-time';
import { StageBadge } from '@/components/stage-badge';
import { EmptyState, ErrorState } from '@/components/states';
import { StatusBadge } from '@/components/status/status-badge';
import { TechList } from '@/components/tech-badge';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/misc';
import { ApiError, errorMessage } from '@/lib/api';
import { cn } from '@/lib/utils';
import { usePublicProject, usePublicResponseTimes, usePublicUptime } from './hooks';

function Panel({ title, action, children }: { title: string; action?: ReactNode; children: ReactNode }) {
  return (
    <section className="grid gap-4 rounded-xl border border-border bg-surface p-5 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="font-semibold text-[17px] leading-6">{title}</h2>
        {action}
      </div>
      {children}
    </section>
  );
}

function ExternalLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <Button variant="secondary" size="sm" asChild>
      <a href={href} target="_blank" rel="noopener noreferrer">
        {children}
        <ArrowUpRight aria-hidden />
        <span className="sr-only"> (opens in a new tab)</span>
      </a>
    </Button>
  );
}

function UptimePanel({ slug, summary }: { slug: string; summary: Record<Range, number | null> }) {
  const [range, setRange] = useState<Range>('30d');
  const q = usePublicUptime(slug, range, true);
  return (
    <Panel title="Uptime" action={<RangeTabs value={range} onChange={setRange} />}>
      <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
        <span className="font-medium font-mono text-[28px] leading-9 tnum">
          {formatUptime(summary[range])}
        </span>
        <span className="font-mono text-muted text-xs tnum">
          {(['24h', '7d', '30d'] as const)
            .filter((r) => r !== range)
            .map((r) => `${r} ${formatUptime(summary[r])}`)
            .join(' · ')}
        </span>
        {q.data && q.data.coverage < 0.9 && q.data.percent !== null ? (
          <span className="rounded-sm bg-warning-subtle px-1.5 text-warning text-xs">
            Coverage {formatCoverage(q.data.coverage)}
          </span>
        ) : null}
      </div>
      {q.isError ? (
        <ErrorState message="Couldn't load uptime data." onRetry={() => q.refetch()} />
      ) : (
        <div className={cn('transition-opacity duration-150', q.isPlaceholderData && 'opacity-50')}>
          <UptimeBar data={q.data} />
        </div>
      )}
      <UptimeLegend data={q.data} />
    </Panel>
  );
}

function ResponsePanel({
  slug,
  stats,
}: {
  slug: string;
  stats: { avgMs: number | null; minMs: number | null; maxMs: number | null };
}) {
  const [range, setRange] = useState<Range>('24h');
  const q = usePublicResponseTimes(slug, range, true);
  return (
    <Panel title="HTTP response time" action={<RangeTabs value={range} onChange={setRange} />}>
      <p className="-mt-2 text-muted text-sm">
        Time until the server's first response headers, measured from our server. It doesn't include page load
        or rendering time.
      </p>
      <p className="font-mono text-muted text-xs tnum">
        24h · avg {formatMs(stats.avgMs)} · min {formatMs(stats.minMs)} · max {formatMs(stats.maxMs)}
      </p>
      {q.isError ? (
        <ErrorState message="Couldn't load response times." onRetry={() => q.refetch()} />
      ) : (
        <div className={cn('transition-opacity duration-150', q.isPlaceholderData && 'opacity-50')}>
          <ResponseTimeChart data={q.data} height={240} />
        </div>
      )}
    </Panel>
  );
}

/** Public project page (DESIGN §10.1). Only what the project exposes; no incidents. */
export function PublicProjectPage() {
  const slug = useParams().slug ?? '';
  const q = usePublicProject(slug);
  const p = q.data;

  useEffect(() => {
    document.title = p ? `${p.name ?? UNNAMED} — Igor Józefowicz` : 'Igor Józefowicz — Projects';
  }, [p]);

  const back = (
    <Link to="/" className="inline-flex w-fit items-center gap-1.5 text-muted text-sm hover:text-foreground">
      <ArrowLeft className="size-4" aria-hidden /> All projects
    </Link>
  );

  if (q.isPending) {
    return (
      <div className="grid gap-6 pt-10">
        {back}
        <Skeleton className="h-40 rounded-xl" />
        <Skeleton className="h-56 rounded-xl" />
      </div>
    );
  }
  if (q.isError) {
    const missing = q.error instanceof ApiError && q.error.status === 404;
    return (
      <div className="grid gap-6 pt-10">
        {back}
        {missing ? (
          <div className="rounded-xl border border-border border-dashed">
            <EmptyState
              icon={FileQuestion}
              title="Project not found"
              hint="It may have been removed or isn't public."
              action={
                <Button variant="secondary" size="sm" asChild>
                  <Link to="/">All projects</Link>
                </Button>
              }
            />
          </div>
        ) : (
          <ErrorState message={errorMessage(q.error)} onRetry={() => q.refetch()} />
        )}
      </div>
    );
  }

  if (!p) return null;
  const commit = p.lastCommitAt !== undefined || p.lastCommitMessage !== undefined;
  return (
    <div className="grid gap-6 pt-10">
      {back}
      <header className="grid gap-5 rounded-xl border border-border bg-surface p-5 sm:p-8">
        <div className="flex flex-wrap items-start gap-5">
          <PublicLogo card={p} size={72} />
          <div className="grid min-w-0 flex-1 gap-2">
            <h1
              className={cn(
                'font-semibold text-[32px] leading-10 tracking-[-0.02em]',
                !p.name && 'text-muted',
              )}
            >
              {p.name ?? UNNAMED}
            </h1>
            <div className="flex flex-wrap items-center gap-2">
              {p.stage ? <StageBadge stage={p.stage} /> : null}
              {p.status ? <StatusBadge status={p.status} /> : null}
            </div>
          </div>
        </div>
        {p.description ? <p className="max-w-[70ch] text-muted leading-7">{p.description}</p> : null}
        {p.technologies?.length ? <TechList techs={p.technologies} max={50} /> : null}
        {p.appUrl || p.repoUrl ? (
          <div className="flex flex-wrap gap-2">
            {p.appUrl ? <ExternalLink href={p.appUrl}>Visit {hostnameOf(p.appUrl)}</ExternalLink> : null}
            {p.repoUrl ? <ExternalLink href={p.repoUrl}>Repository</ExternalLink> : null}
          </div>
        ) : null}
      </header>

      {p.uptime ? <UptimePanel slug={p.slug} summary={p.uptime} /> : null}
      {p.responseStats24h ? <ResponsePanel slug={p.slug} stats={p.responseStats24h} /> : null}
      {commit ? (
        <Panel title="Activity">
          <p className="text-sm">
            {p.lastCommitAt !== undefined ? (
              <>
                Last commit <RelativeTime t={p.lastCommitAt} />
              </>
            ) : (
              'Last commit'
            )}
          </p>
          {p.lastCommitMessage ? (
            <p className="font-mono text-muted text-sm">“{p.lastCommitMessage}”</p>
          ) : null}
        </Panel>
      ) : null}
    </div>
  );
}
