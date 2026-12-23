import type { Range } from '@shared/constants';
import { formatMs } from '@shared/format';
import type { ResponseSeriesDto } from '@shared/types';
import { useMemo } from 'react';
import {
  Area,
  CartesianGrid,
  ComposedChart,
  Line,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Skeleton } from '@/components/ui/misc';
import { formatAbsolute, formatClock, formatDate, formatWeekday } from '@/lib/relative-time';

const tickFormatter = (range: Range) => (t: number) =>
  range === '24h' ? formatClock(t) : range === '7d' ? formatWeekday(t) : formatDate(t);

interface Row {
  t: number;
  avg: number | null;
  band: [number, number] | null;
  fail: number;
}

function ChartTooltip({ active, payload }: { active?: boolean; payload?: { payload: Row }[] }) {
  const row = payload?.[0]?.payload;
  if (!active || !row) return null;
  return (
    <div className="grid gap-0.5 rounded-md border border-border bg-surface-raised px-3 py-2 text-xs shadow-float">
      <span className="text-muted">{formatAbsolute(row.t)}</span>
      {row.avg !== null ? (
        <span className="font-mono tnum">avg {formatMs(row.avg)}</span>
      ) : (
        <span className="text-muted">No successful checks</span>
      )}
      {row.band ? (
        <span className="font-mono text-muted tnum">
          {formatMs(row.band[0])} – {formatMs(row.band[1])}
        </span>
      ) : null}
      {row.fail > 0 ? <span className="text-danger">{row.fail} failed</span> : null}
    </div>
  );
}

/** HTTP response time: avg line, min–max band, threshold line (DESIGN §7.7). */
export function ResponseTimeChart({
  data,
  height = 220,
}: {
  data: ResponseSeriesDto | undefined;
  height?: number;
}) {
  const rows = useMemo<Row[]>(
    () =>
      (data?.points ?? []).map((p) => ({
        t: p.t,
        avg: p.avgMs,
        band: p.minMs !== null && p.maxMs !== null ? [p.minMs, p.maxMs] : null,
        fail: p.failCount,
      })),
    [data],
  );
  if (!data) return <Skeleton style={{ height }} className="w-full" />;
  const hasData = rows.some((r) => r.avg !== null);
  if (!hasData) {
    return (
      <div
        style={{ height }}
        className="hatch flex items-center justify-center rounded-md text-muted text-sm"
      >
        No response data in this range.
      </div>
    );
  }
  return (
    <div style={{ height }} className="w-full" role="img" aria-label={`HTTP response time, ${data.range}`}>
      <ResponsiveContainer width="100%" height="100%">
        <ComposedChart data={rows} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
          <CartesianGrid vertical={false} stroke="var(--chart-grid)" />
          <XAxis
            dataKey="t"
            type="number"
            scale="time"
            domain={['dataMin', 'dataMax']}
            tickFormatter={tickFormatter(data.range)}
            stroke="var(--chart-axis)"
            tick={{ fontSize: 11, fill: 'var(--chart-axis)' }}
            tickLine={false}
            axisLine={false}
            minTickGap={32}
          />
          <YAxis
            width={52}
            tickFormatter={(v: number) => formatMs(v)}
            stroke="var(--chart-axis)"
            tick={{ fontSize: 11, fill: 'var(--chart-axis)' }}
            tickLine={false}
            axisLine={false}
          />
          <Tooltip
            content={<ChartTooltip />}
            cursor={{ stroke: 'var(--chart-axis)', strokeDasharray: '3 3' }}
          />
          <Area
            dataKey="band"
            stroke="none"
            fill="var(--chart-band)"
            fillOpacity={1}
            isAnimationActive={false}
            connectNulls={false}
          />
          <Line
            dataKey="avg"
            stroke="var(--chart-line)"
            strokeWidth={1.75}
            dot={false}
            isAnimationActive={false}
            connectNulls={false}
          />
          <ReferenceLine
            y={data.thresholdMs}
            stroke="var(--chart-threshold)"
            strokeDasharray="4 4"
            ifOverflow="extendDomain"
            label={{
              value: 'Degraded',
              position: 'insideTopRight',
              fontSize: 11,
              fill: 'var(--chart-threshold)',
            }}
          />
        </ComposedChart>
      </ResponsiveContainer>
    </div>
  );
}
