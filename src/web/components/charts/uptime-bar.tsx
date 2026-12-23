import type { SegmentState } from '@shared/constants';
import { formatCoverage, formatDuration, formatUptime } from '@shared/format';
import type { UptimeDto, UptimeSegmentDto } from '@shared/types';
import { Tooltip } from '@/components/ui/menu';
import { Skeleton } from '@/components/ui/misc';
import { formatAbsolute } from '@/lib/relative-time';
import { cn } from '@/lib/utils';

/** Display state: the API states plus `before`, a segment that ends before the first check. */
type BarState = SegmentState | 'before';

const SEGMENT_CLASS: Record<BarState, string> = {
  up: 'bg-success',
  degraded: 'bg-warning',
  down: 'bg-danger',
  no_data: 'hatch bg-surface-sunken',
  paused: 'bg-surface-raised',
  offline: 'hatch bg-surface-raised',
  before: 'bg-surface-sunken',
};

const SEGMENT_LABEL: Record<BarState, string> = {
  up: 'Operational',
  degraded: 'Degraded',
  down: 'Down',
  no_data: 'No data',
  paused: 'Paused',
  offline: 'Monitor offline',
  before: 'Not monitored yet',
};

const LEGEND_ORDER: BarState[] = ['up', 'degraded', 'down', 'no_data', 'paused', 'offline', 'before'];

/**
 * "Not monitored yet" and "no data" are different things: a segment that ends before the first
 * check is drawn as a flat, quiet track; the hatch is kept for real gaps (DESIGN §7.7).
 */
export function barState(s: UptimeSegmentDto, since: number | null): BarState {
  return s.state === 'no_data' && since !== null && s.end <= since ? 'before' : s.state;
}

function SegmentTooltip({ s, state }: { s: UptimeSegmentDto; state: BarState }) {
  return (
    <div className="grid gap-0.5 text-xs">
      <span className="text-muted">
        {formatAbsolute(s.start)} – {formatAbsolute(s.end)}
      </span>
      <span className="font-medium">{SEGMENT_LABEL[state]}</span>
      {s.uptime !== null ? <span className="font-mono tnum">Uptime {formatUptime(s.uptime)}</span> : null}
      {s.downMs > 0 ? <span className="font-mono tnum">Down {formatDuration(s.downMs)}</span> : null}
      {s.coverage < 1 && state !== 'before' ? (
        <span className="text-muted">Coverage {formatCoverage(s.coverage)}</span>
      ) : null}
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
      {data.segments.map((s) => {
        const state = barState(s, data.since);
        return (
          <Tooltip key={s.start} content={<SegmentTooltip s={s} state={state} />}>
            <span
              tabIndex={compact ? -1 : 0}
              className={cn(
                'min-w-[2px] flex-1 rounded-[2px] outline-none focus-visible:ring-2 focus-visible:ring-ring',
                SEGMENT_CLASS[state],
              )}
            />
          </Tooltip>
        );
      })}
    </div>
  );
}

/** Legend for the states actually present in the bar (DESIGN §7.7). */
export function UptimeLegend({ data }: { data: UptimeDto | undefined }) {
  if (!data) return <div className="h-5" />;
  const present = new Set(data.segments.map((s) => barState(s, data.since)));
  const items = LEGEND_ORDER.filter((s) => present.has(s));
  return (
    <ul className="flex flex-wrap gap-x-4 gap-y-1 text-muted text-xs">
      {items.map((s) => (
        <li key={s} className="inline-flex items-center gap-1.5">
          <span
            aria-hidden
            className={cn(
              'inline-block size-2.5 rounded-[2px]',
              SEGMENT_CLASS[s],
              s === 'before' && 'ring-1 ring-border-strong ring-inset',
            )}
          />
          {SEGMENT_LABEL[s]}
        </li>
      ))}
    </ul>
  );
}
