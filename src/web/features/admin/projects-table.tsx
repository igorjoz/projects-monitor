import { formatMs, formatUptime } from '@shared/format';
import type { AdminProjectDto } from '@shared/types';
import { ChevronDown, Globe, Lock } from 'lucide-react';
import { Fragment, type ReactNode, useState } from 'react';
import { Link } from 'react-router';
import { LogoAvatar } from '@/components/logo-avatar';
import { RelativeTime } from '@/components/relative-time';
import { StageBadge } from '@/components/stage-badge';
import { StatusBadge } from '@/components/status/status-badge';
import { Button } from '@/components/ui/button';
import { TBody, Td, THead, Th, Tr } from '@/components/ui/table';
import { cn } from '@/lib/utils';
import { ProjectActionsMenu, QuickEditPopover } from './project-actions';

/**
 * Columns hidden on `md` and below; they move into the row's expanded detail (DESIGN §7.12).
 * Below `sm` the status also moves, under the project name.
 */
const WIDE = 'hidden lg:table-cell';

function Visibility({ isPublic }: { isPublic: boolean }) {
  return isPublic ? (
    <span className="inline-flex items-center gap-1.5 text-sm">
      <Globe className="size-3.5 text-muted" aria-hidden /> Public
    </span>
  ) : (
    <span className="inline-flex items-center gap-1.5 text-muted text-sm">
      <Lock className="size-3.5" aria-hidden /> Private
    </span>
  );
}

const uptime = (v: number | null) => (v === null ? '—' : formatUptime(v));
const lastCommit = (p: AdminProjectDto) =>
  p.github?.lastCommit ? <RelativeTime t={p.github.lastCommit.at} /> : '—';
const lastCheck = (p: AdminProjectDto) =>
  p.monitor.lastCheckAt ? <RelativeTime t={p.monitor.lastCheckAt} /> : '—';

/** The dashboard's table view (DESIGN §7.12). */
export function ProjectsTable({ projects }: { projects: AdminProjectDto[] }) {
  const [open, setOpen] = useState<number | null>(null);
  return (
    <div className="overflow-clip rounded-xl border border-border bg-surface">
      <table className="w-full border-collapse text-sm">
        <THead className="sticky top-14 z-10 bg-surface [&_th]:px-3">
          <Tr className="hover:bg-transparent">
            <Th className="w-full lg:w-auto">Project</Th>
            <Th className="hidden sm:table-cell">Status</Th>
            <Th className={WIDE}>Stage</Th>
            <Th className={WIDE}>Visibility</Th>
            <Th className={cn(WIDE, 'text-right')}>Response</Th>
            <Th className={cn(WIDE, 'text-right')}>Uptime 7d</Th>
            <Th className={WIDE}>Last commit</Th>
            <Th className={WIDE}>Last check</Th>
            <Th className="w-0 text-right">
              <span className="sr-only">Actions</span>
            </Th>
          </Tr>
        </THead>
        <TBody className="[&_td]:px-3">
          {projects.map((p) => {
            const expanded = open === p.id;
            const detailId = `project-row-${p.id}`;
            return (
              <Fragment key={p.id}>
                <Tr className={cn(expanded && 'border-b-0')}>
                  <Td className="max-w-0 lg:max-w-none">
                    <div className="flex min-w-0 items-center gap-3">
                      <LogoAvatar name={p.displayName} seed={p.publicSlug} src={p.logo.url} size={24} />
                      <div className="min-w-0">
                        <Link
                          to={`/admin/projects/${p.id}`}
                          className="block truncate font-medium hover:underline"
                        >
                          {p.displayName}
                        </Link>
                        <span className="hidden truncate font-mono text-subtle text-xs sm:block">
                          {p.publicSlug}
                        </span>
                        {/* Phones: the status moves under the name to leave the name room. */}
                        <div className="mt-1 sm:hidden">
                          <StatusBadge status={p.monitor.status} verifying={p.monitor.verifying} />
                        </div>
                      </div>
                    </div>
                  </Td>
                  <Td className="hidden sm:table-cell">
                    <StatusBadge status={p.monitor.status} verifying={p.monitor.verifying} />
                  </Td>
                  <Td className={WIDE}>
                    <StageBadge stage={p.stage} />
                  </Td>
                  <Td className={WIDE}>
                    <Visibility isPublic={p.isPublic} />
                  </Td>
                  <Td className={cn(WIDE, 'text-right font-mono tnum')}>
                    {formatMs(p.monitor.lastResponseMs)}
                  </Td>
                  <Td className={cn(WIDE, 'text-right font-mono tnum')}>{uptime(p.uptime7d)}</Td>
                  <Td className={cn(WIDE, 'whitespace-nowrap text-muted')}>{lastCommit(p)}</Td>
                  <Td className={cn(WIDE, 'whitespace-nowrap text-muted')}>{lastCheck(p)}</Td>
                  <Td className="px-2 text-right">
                    <div className="flex items-center justify-end">
                      <Button
                        variant="ghost"
                        size="icon-sm"
                        className="lg:hidden"
                        aria-expanded={expanded}
                        aria-controls={detailId}
                        aria-label={`${expanded ? 'Hide' : 'Show'} details for ${p.displayName}`}
                        onClick={() => setOpen(expanded ? null : p.id)}
                      >
                        <ChevronDown
                          className={cn('transition-transform duration-150', expanded && 'rotate-180')}
                        />
                      </Button>
                      <QuickEditPopover project={p} className="hidden lg:inline-flex" />
                      <ProjectActionsMenu project={p} />
                    </div>
                  </Td>
                </Tr>
                {expanded ? (
                  <tr id={detailId} className="border-border border-b lg:hidden">
                    <td colSpan={3} className="px-4 pb-4">
                      <dl className="grid grid-cols-2 gap-x-4 gap-y-3 text-xs sm:grid-cols-3">
                        <Detail label="Stage">
                          <StageBadge stage={p.stage} />
                        </Detail>
                        <Detail label="Visibility">
                          <Visibility isPublic={p.isPublic} />
                        </Detail>
                        <Detail label="Response" mono>
                          {formatMs(p.monitor.lastResponseMs)}
                        </Detail>
                        <Detail label="Uptime 7d" mono>
                          {uptime(p.uptime7d)}
                        </Detail>
                        <Detail label="Last commit">{lastCommit(p)}</Detail>
                        <Detail label="Last check">{lastCheck(p)}</Detail>
                      </dl>
                      <QuickEditPopover project={p} labelled className="mt-4" />
                    </td>
                  </tr>
                ) : null}
              </Fragment>
            );
          })}
        </TBody>
      </table>
    </div>
  );
}

function Detail({ label, mono, children }: { label: string; mono?: boolean; children: ReactNode }) {
  return (
    <div>
      <dt className="text-muted">{label}</dt>
      <dd className={cn('mt-1 text-sm', mono && 'font-mono tnum')}>{children}</dd>
    </div>
  );
}
