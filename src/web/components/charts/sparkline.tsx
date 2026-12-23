import { cn } from '@/lib/utils';

/**
 * Splits a series into runs of consecutive non-null values and maps them to SVG polyline points
 * in a 0..100 × 0..height box. Nulls (failed checks) break the line; it is never interpolated.
 */
export function sparklinePaths(values: (number | null)[], height: number, pad = 2): string[] {
  const nums = values.filter((v): v is number => v !== null);
  if (nums.length === 0) return [];
  const min = Math.min(...nums);
  const max = Math.max(...nums);
  const span = max - min || 1;
  const step = values.length > 1 ? 100 / (values.length - 1) : 0;
  const y = (v: number) => (max === min ? height / 2 : pad + (1 - (v - min) / span) * (height - 2 * pad));
  const runs: string[] = [];
  let run: string[] = [];
  values.forEach((v, i) => {
    if (v === null) {
      if (run.length) runs.push(run.join(' '));
      run = [];
      return;
    }
    run.push(`${(i * step).toFixed(2)},${y(v).toFixed(2)}`);
  });
  if (run.length) runs.push(run.join(' '));
  return runs;
}

/** A tiny axis-less trend line for stat cards (DESIGN §7.6). Decorative: the value is next to it. */
export function Sparkline({
  values,
  height = 28,
  className,
}: {
  values: (number | null)[];
  height?: number;
  className?: string;
}) {
  const paths = sparklinePaths(values, height);
  if (values.filter((v) => v !== null).length < 2) return null;
  return (
    <svg
      viewBox={`0 0 100 ${height}`}
      preserveAspectRatio="none"
      className={cn('w-full overflow-visible', className)}
      style={{ height }}
      aria-hidden
    >
      {paths.map((points) =>
        points.includes(' ') ? (
          <polyline
            key={points}
            points={points}
            fill="none"
            className="stroke-chart-line"
            strokeWidth={1.5}
            strokeLinejoin="round"
            strokeLinecap="round"
            vectorEffect="non-scaling-stroke"
          />
        ) : null,
      )}
    </svg>
  );
}
