import type { Range } from '@shared/constants';
import { formatMs } from '@shared/format';
import { ArrowUp } from 'lucide-react';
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

/** Admin series carry min/max, failures and the threshold; public series only the average (DESIGN §8.1). */
export interface ChartSeries {
  range: Range;
  thresholdMs?: number;
  points: {
    t: number;
    avgMs: number | null;
    minMs?: number | null;
    maxMs?: number | null;
    failCount?: number;
  }[];
}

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

/**
 * The threshold line is drawn only when the data comes close to it (max ≥ 1/1.5 of the threshold).
 * Otherwise it would stretch the Y axis and flatten the series against the bottom edge; an
 * off-scale marker in the top-right corner names the threshold instead (DESIGN §8.1).
 */
export const THRESHOLD_VISIBLE_RATIO = 1.5;

export function thresholdInScale(dataMaxMs: number, thresholdMs: number): boolean {
  return dataMaxMs * THRESHOLD_VISIBLE_RATIO >= thresholdMs;
}

/**
 * Round Y ticks for `[0, max × 1.2]`: a 1/2/2.5/5 × 10ⁿ step, about four intervals, so the axis
 * reads 0 / 100 / 200 / 300 ms instead of 0 / 85 / 170 / 252 ms.
 */
export function niceTicks(maxMs: number, intervals = 4): number[] {
  const top = Math.max(maxMs * 1.2, 10);
  const raw = top / intervals;
  const pow = 10 ** Math.floor(Math.log10(raw));
  const step = ([1, 2, 2.5, 5, 10].find((m) => m * pow >= raw) ?? 10) * pow;
  const n = Math.ceil(top / step);
  return Array.from({ length: n + 1 }, (_, i) => i * step);
}

const tick = { fontSize: 11, fill: 'var(--chart-axis)', fontFamily: 'var(--font-mono)' };

/** HTTP response time: avg line over a soft area, min–max band, threshold line (DESIGN §8.1). */
export function ResponseTimeChart({
  data,
  height = 220,
}: {
  data: ChartSeries | undefined;
  height?: number;
}) {
  const rows = useMemo<Row[]>(
    () =>
      (data?.points ?? []).map((p) => ({
        t: p.t,
        avg: p.avgMs,
        band: p.minMs != null && p.maxMs != null ? [p.minMs, p.maxMs] : null,
        fail: p.failCount ?? 0,
      })),
    [data],
  );
  const dataMax = useMemo(() => rows.reduce((m, r) => Math.max(m, r.band?.[1] ?? 0, r.avg ?? 0), 0), [rows]);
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
  const threshold = data.thresholdMs;
  const showThreshold = threshold !== undefined && thresholdInScale(dataMax, threshold);
  const ticks = niceTicks(showThreshold ? Math.max(dataMax, threshold) : dataMax);
  const thresholdLabel = threshold !== undefined ? `Degraded > ${formatMs(threshold)}` : '';
  return (
    <div
      style={{ height }}
      className="relative w-full"
      role="img"
      aria-label={`HTTP response time, ${data.range}`}
    >
      {showThreshold || threshold === undefined ? null : (
        <span className="pointer-events-none absolute top-0 right-2 z-10 inline-flex items-center gap-1 font-mono text-[11px] text-chart-threshold tnum">
          {thresholdLabel} <ArrowUp className="size-3" aria-hidden />
        </span>
      )}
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
            tick={tick}
            tickLine={false}
            axisLine={false}
            minTickGap={32}
          />
          <YAxis
            width={64}
            domain={[0, ticks[ticks.length - 1]!]}
            ticks={ticks}
            interval={0}
            tickFormatter={(v: number) => formatMs(v)}
            stroke="var(--chart-axis)"
            tick={tick}
            tickLine={false}
            axisLine={false}
          />
          <Tooltip
            content={<ChartTooltip />}
            cursor={{ stroke: 'var(--chart-axis)', strokeDasharray: '3 3' }}
          />
          <Area
            dataKey="avg"
            stroke="none"
            fill="var(--chart-area)"
            fillOpacity={1}
            baseValue={0}
            isAnimationActive={false}
            connectNulls={false}
            activeDot={false}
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
          {showThreshold ? (
            <ReferenceLine
              y={threshold}
              stroke="var(--chart-threshold)"
              strokeDasharray="4 4"
              ifOverflow="discard"
              label={{
                value: thresholdLabel,
                position: 'insideTopRight',
                fontSize: 11,
                fontFamily: 'var(--font-mono)',
                fill: 'var(--chart-threshold)',
              }}
            />
          ) : null}
        </ComposedChart>
      </ResponsiveContainer>
    </div>
  );
}
