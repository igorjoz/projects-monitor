import type { SegmentState } from '@shared/constants';
import { formatCoverage, formatDuration, formatUptime } from '@shared/format';
import type { UptimeDto, UptimeSegmentDto } from '@shared/types';
import { Tooltip } from '@/components/ui/menu';
import { Skeleton } from '@/components/ui/misc';
import { formatAbsolute } from '@/lib/relative-time';
import { cn } from '@/lib/utils';

const SEGMENT_CLASS: Record<SegmentState, string> = {
  up: 'bg-success',
  degraded: 'bg-warning',
  down: 'bg-danger',
  no_data: 'hatch bg-surface-sunken',
  paused: 'bg-surface-raised',
  offline: 'hatch bg-surface-raised',
};

const SEGMENT_LABEL: Record<SegmentState, string> = {
  up: 'Operational',
  degraded: 'Degraded',
  down: 'Down',
  no_data: 'No data',
  paused: 'Paused',
  offline: 'Monitor offline',
};

function SegmentTooltip({ s }: { s: UptimeSegmentDto }) {
  return (
    <div className="grid gap-0.5 text-xs">
      <span className="text-muted">
        {formatAbsolute(s.start)} – {formatAbsolute(s.end)}
      </span>
      <span className="font-medium">{SEGMENT_LABEL[s.state]}</span>
      {s.uptime !== null ? <span className="font-mono tnum">Uptime {formatUptime(s.uptime)}</span> : null}
      {s.downMs > 0 ? <span className="font-mono tnum">Down {formatDuration(s.downMs)}</span> : null}
      {s.coverage < 1 ? <span className="text-muted">Coverage {formatCoverage(s.coverage)}</span> : null}
    </div>
  );
}

export function UptimeBar({ data, compact }: { data: UptimeDto | undefined; compact?: boolean }) {
  const h = compact ? 'h-6' : 'h-8';
  if (!data) return <Skeleton className={cn(h, 'w-full')} />;
  return (
    <div
      className={cn('flex w-full items-stretch gap-[2px]', h)}
      role="img"
      aria-label={`Uptime ${data.range}: ${data.percent === null ? 'no data' : formatUptime(data.percent)}`}
    >
      {data.segments.map((s) => (
        <Tooltip key={s.start} content={<SegmentTooltip s={s} />}>
          <span
            tabIndex={compact ? -1 : 0}
            className={cn(
              'min-w-[2px] flex-1 rounded-[2px] outline-none focus-visible:ring-2 focus-visible:ring-ring',
              SEGMENT_CLASS[s.state],
            )}
          />
        </Tooltip>
      ))}
    </div>
  );
}

export function UptimeLegend() {
  const items: SegmentState[] = ['up', 'degraded', 'down', 'no_data', 'paused', 'offline'];
  return (
    <ul className="flex flex-wrap gap-x-4 gap-y-1 text-muted text-xs">
      {items.map((s) => (
        <li key={s} className="inline-flex items-center gap-1.5">
          <span aria-hidden className={cn('inline-block size-2.5 rounded-[2px]', SEGMENT_CLASS[s])} />
          {SEGMENT_LABEL[s]}
        </li>
      ))}
    </ul>
  );
}
