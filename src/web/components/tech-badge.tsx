/** Admin `TechnologyDto` and public technologies both fit. */
export interface TechLike {
  slug: string;
  name: string;
  iconPath?: string | null;
}

import { Code2 } from 'lucide-react';
import { Tooltip } from '@/components/ui/menu';
import { cn } from '@/lib/utils';

export function TechIcon({
  tech,
  className,
}: {
  tech: Pick<TechLike, 'iconPath' | 'name'>;
  className?: string;
}) {
  if (!tech.iconPath) return <Code2 aria-hidden className={cn('size-3.5 text-muted', className)} />;
  return (
    <svg viewBox="0 0 24 24" aria-hidden className={cn('size-3.5 fill-current text-muted', className)}>
      <path d={tech.iconPath} />
    </svg>
  );
}

export function TechBadge({ tech }: { tech: TechLike }) {
  return (
    <span className="inline-flex h-6 items-center gap-1.5 rounded-sm border border-border bg-surface-raised px-2 text-foreground text-xs">
      <TechIcon tech={tech} />
      {tech.name}
    </span>
  );
}

/** Up to `max` badges plus a "+N" chip listing the rest (DESIGN §7.3). */
export function TechList({ techs, max = 4 }: { techs: TechLike[]; max?: number }) {
  if (techs.length === 0) return null;
  const shown = techs.slice(0, max);
  const rest = techs.slice(max);
  return (
    <ul className="flex flex-wrap gap-1.5" aria-label="Technology stack">
      {shown.map((t) => (
        <li key={t.slug}>
          <TechBadge tech={t} />
        </li>
      ))}
      {rest.length ? (
        <li>
          <Tooltip content={rest.map((t) => t.name).join(', ')}>
            <button
              type="button"
              className="inline-flex h-6 items-center rounded-sm border border-border px-2 text-muted text-xs"
            >
              +{rest.length}
            </button>
          </Tooltip>
        </li>
      ) : null}
    </ul>
  );
}
