import type { LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';

export function StatCard({
  label,
  value,
  sub,
  icon: Icon,
  onClick,
  active,
  className,
}: {
  label: string;
  value: ReactNode;
  sub?: ReactNode;
  icon?: LucideIcon;
  onClick?: () => void;
  active?: boolean;
  className?: string;
}) {
  const content = (
    <>
      <div className="flex items-start justify-between gap-3">
        <span className="font-medium text-muted text-xs tracking-[0.01em]">{label}</span>
        {Icon ? <Icon className="size-4 text-subtle" aria-hidden /> : null}
      </div>
      <div className="mt-3 font-medium font-mono text-[32px] leading-10 tracking-[-0.02em] tnum sm:text-[40px] sm:leading-[44px]">
        {value}
      </div>
      {sub ? <div className="mt-1 text-muted text-xs">{sub}</div> : null}
    </>
  );
  const cls = cn(
    'rounded-xl border border-border bg-surface p-5 text-left sm:p-6',
    onClick && 'transition-colors duration-150 hover:border-border-strong',
    active && 'border-primary',
    className,
  );
  return onClick ? (
    <button type="button" onClick={onClick} className={cls} aria-pressed={active}>
      {content}
    </button>
  ) : (
    <div className={cls}>{content}</div>
  );
}
