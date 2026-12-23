import { formatAbsolute, relativeTime } from '@/lib/relative-time';
import { useNow } from '@/lib/use-now';

export function RelativeTime({ t, className }: { t: number; className?: string }) {
  const now = useNow();
  return (
    <time dateTime={new Date(t).toISOString()} title={formatAbsolute(t)} className={className}>
      {relativeTime(t, now)}
    </time>
  );
}
