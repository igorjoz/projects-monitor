import type { ComponentProps } from 'react';
import { cn } from '@/lib/utils';

export function Skeleton({ className, ...props }: ComponentProps<'div'>) {
  return <div className={cn('animate-pulse rounded-md bg-surface-raised', className)} {...props} />;
}

export function Separator({ className, vertical, ...props }: ComponentProps<'div'> & { vertical?: boolean }) {
  return (
    // biome-ignore lint/a11y/useSemanticElements: <hr> can't be vertical inside flex rows
    <div
      role="separator"
      aria-orientation={vertical ? 'vertical' : 'horizontal'}
      className={cn(vertical ? 'h-full w-px' : 'h-px w-full', 'shrink-0 bg-border', className)}
      {...props}
    />
  );
}

export function Kbd({ className, ...props }: ComponentProps<'kbd'>) {
  return (
    <kbd
      className={cn(
        'rounded border border-border bg-surface-sunken px-1.5 font-mono text-[11px] text-muted',
        className,
      )}
      {...props}
    />
  );
}

export function VisuallyHidden(props: ComponentProps<'span'>) {
  return <span className="sr-only" {...props} />;
}
