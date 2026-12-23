import { ERROR_KIND_LABELS } from '@shared/constants';
import { formatMs, formatUptime } from '@shared/format';
import type { AdminProjectDto } from '@shared/types';
import { hostnameOf } from '@shared/url';
import { EllipsisVertical, Loader2, Pause, Pencil, Play, RefreshCw } from 'lucide-react';
import { Link, useNavigate } from 'react-router';
import { LogoAvatar } from '@/components/logo-avatar';
import { RelativeTime } from '@/components/relative-time';
import { StageBadge } from '@/components/stage-badge';
import { StatusBadge } from '@/components/status/status-badge';
import { TechList } from '@/components/tech-badge';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  Tooltip,
} from '@/components/ui/menu';
import { cn } from '@/lib/utils';
import { useCheckNow, usePauseResume } from './hooks';

export function AdminProjectCard({ project: p }: { project: AdminProjectDto }) {
  const navigate = useNavigate();
  const check = useCheckNow();
  const pauseResume = usePauseResume();
  const m = p.monitor;
  const monitored = m.status !== 'not_monitored';
  const paused = m.status === 'paused';
  const checking = check.isPending && check.variables === p.id;

  return (
    <article
      className={cn(
        'group relative flex flex-col gap-4 rounded-xl border bg-surface p-5 transition-colors duration-150 hover:border-border-strong',
        m.status === 'down' ? 'border-danger/50' : 'border-border',
      )}
    >
      <header className="flex items-start gap-3">
        <LogoAvatar name={p.displayName} seed={p.publicSlug} />
        <div className="min-w-0 flex-1">
          <h3 className="truncate font-semibold text-[15px]">
            <Link to={`/admin/projects/${p.id}`} className="after:absolute after:inset-0 after:rounded-xl">
              {p.displayName}
            </Link>
          </h3>
          <p className="truncate text-muted text-xs">{p.appUrl ? hostnameOf(p.appUrl) : 'No app URL'}</p>
        </div>
        <div className="relative z-10">
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="icon-sm" aria-label={`Actions for ${p.displayName}`}>
                <EllipsisVertical />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem onSelect={() => navigate(`/admin/projects/${p.id}/edit`)}>
                <Pencil /> Edit
              </DropdownMenuItem>
              {monitored ? (
                <DropdownMenuItem
                  onSelect={() => pauseResume.mutate({ id: p.id, action: paused ? 'resume' : 'pause' })}
                  disabled={p.stage === 'archived'}
                >
                  {paused ? <Play /> : <Pause />} {paused ? 'Resume monitoring' : 'Pause monitoring'}
                </DropdownMenuItem>
              ) : null}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </header>

      <div className="flex flex-wrap items-center gap-2">
        <StatusBadge status={m.status} verifying={m.verifying} />
        <StageBadge stage={p.stage} />
        {!p.isPublic ? <span className="text-subtle text-xs">Private</span> : null}
      </div>

      <dl className="grid grid-cols-3 gap-3 text-xs">
        <div>
          <dt className="text-muted">Uptime 7d</dt>
          <dd className="mt-0.5 font-mono text-sm tnum">
            {p.uptime7d === null ? '—' : formatUptime(p.uptime7d)}
          </dd>
        </div>
        <div>
          <dt className="text-muted">Response</dt>
          <dd className="mt-0.5 font-mono text-sm tnum">{formatMs(m.lastResponseMs)}</dd>
        </div>
        <div>
          <dt className="text-muted">Last check</dt>
          <dd className="mt-0.5 text-sm">{m.lastCheckAt ? <RelativeTime t={m.lastCheckAt} /> : '—'}</dd>
        </div>
      </dl>

      {m.status === 'down' && m.lastFailureKind ? (
        <p className="text-danger text-xs">
          {ERROR_KIND_LABELS[m.lastFailureKind]}
          {m.lastHttpStatus ? ` · HTTP ${m.lastHttpStatus}` : ''}
        </p>
      ) : null}

      <TechList techs={p.technologies} max={4} />

      {monitored && !paused ? (
        <footer className="relative z-10 mt-auto flex justify-end">
          <Tooltip content="Run a check now">
            <Button variant="secondary" size="sm" onClick={() => check.mutate(p.id)} disabled={checking}>
              {checking ? <Loader2 className="animate-spin" /> : <RefreshCw />}
              Check now
            </Button>
          </Tooltip>
        </footer>
      ) : null}
    </article>
  );
}
