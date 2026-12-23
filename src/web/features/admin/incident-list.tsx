import { ERROR_KIND_LABELS, type NotificationEvent } from '@shared/constants';
import { formatDuration } from '@shared/format';
import type { IncidentDto, NotificationSummaryDto } from '@shared/types';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { CircleCheck, CircleX, Mail, MailWarning, RotateCw } from 'lucide-react';
import { Link } from 'react-router';
import { toast } from 'sonner';
import { RelativeTime } from '@/components/relative-time';
import { Button } from '@/components/ui/button';
import { Tooltip } from '@/components/ui/menu';
import { api, errorMessage } from '@/lib/api';
import { qk } from '@/lib/query';
import { formatAbsolute } from '@/lib/relative-time';
import { cn } from '@/lib/utils';

function NotificationChip({ event, n }: { event: NotificationEvent; n: NotificationSummaryDto | undefined }) {
  const qc = useQueryClient();
  const retry = useMutation({
    mutationFn: (id: number) => api.post(`/api/admin/notifications/${id}/retry`),
    onSuccess: () => {
      toast.success('Retry queued');
      void qc.invalidateQueries({ queryKey: qk.incidentsAll });
    },
    onError: (e) => toast.error(errorMessage(e)),
  });
  if (!n) return null;
  const label = event === 'down' ? 'Down email' : 'Recovery email';
  const failed = n.status === 'failed';
  const text =
    n.status === 'sent'
      ? 'sent'
      : n.status === 'pending'
        ? n.attempts > 0
          ? `retrying (${n.attempts})`
          : 'queued'
        : n.status;
  return (
    <span className={cn('inline-flex items-center gap-1.5 text-xs', failed ? 'text-danger' : 'text-muted')}>
      {failed ? <MailWarning className="size-3.5" aria-hidden /> : <Mail className="size-3.5" aria-hidden />}
      <Tooltip content={n.lastError ?? (n.sentAt ? `Sent ${formatAbsolute(n.sentAt)}` : label)}>
        <button type="button" className="cursor-default rounded-sm">
          {label}: {text}
        </button>
      </Tooltip>
      {failed ? (
        <Button
          variant="link"
          size="sm"
          className="h-auto p-0 text-xs"
          onClick={() => retry.mutate(n.id)}
          disabled={retry.isPending}
        >
          <RotateCw className="size-3" /> Retry
        </Button>
      ) : null}
    </span>
  );
}

export function IncidentRow({ incident: i, showProject }: { incident: IncidentDto; showProject?: boolean }) {
  const active = i.resolvedAt === null;
  return (
    <li className="grid gap-2 py-4 sm:grid-cols-[1fr_auto] sm:items-start sm:gap-6">
      <div className="flex min-w-0 gap-3">
        {active ? (
          <CircleX className="mt-0.5 size-4 shrink-0 text-danger" aria-label="Active" />
        ) : (
          <CircleCheck className="mt-0.5 size-4 shrink-0 text-success" aria-label="Resolved" />
        )}
        <div className="min-w-0">
          <p className="font-medium text-sm">
            {showProject ? (
              <>
                <Link to={`/admin/projects/${i.projectId}`} className="hover:underline">
                  {i.projectName}
                </Link>
                <span className="text-muted"> · </span>
              </>
            ) : null}
            {ERROR_KIND_LABELS[i.causeKind]}
            {i.causeHttpStatus ? ` (HTTP ${i.causeHttpStatus})` : ''}
          </p>
          {i.causeDetail ? <p className="mt-0.5 truncate text-muted text-xs">{i.causeDetail}</p> : null}
          <p className="mt-1 text-muted text-xs">
            Started <span title={formatAbsolute(i.startedAt)}>{formatAbsolute(i.startedAt)}</span>
            {i.resolvedAt ? <> · resolved {formatAbsolute(i.resolvedAt)}</> : null}
            {' · '}
            {i.failedCheckCount} failed check{i.failedCheckCount === 1 ? '' : 's'}
          </p>
          {i.closedByPause ? (
            <p className="mt-1 text-subtle text-xs">
              Closed because monitoring was paused or the URL changed.
            </p>
          ) : null}
          {i.overlapsMonitorGap ? (
            <p className="mt-1 text-warning text-xs">The monitor was offline during part of this incident.</p>
          ) : null}
          <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1">
            <NotificationChip event="down" n={i.notifications.down} />
            <NotificationChip event="recovered" n={i.notifications.recovered} />
          </div>
        </div>
      </div>
      <div className="pl-7 text-sm sm:pl-0 sm:text-right">
        <span className={cn('font-mono tnum', active && 'text-danger')}>{formatDuration(i.durationMs)}</span>
        <p className="text-muted text-xs">
          {active ? 'ongoing · ' : ''}
          <RelativeTime t={i.startedAt} />
        </p>
      </div>
    </li>
  );
}
