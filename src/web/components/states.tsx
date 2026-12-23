import { AlertCircle, type LucideIcon, TriangleAlert } from 'lucide-react';
import type { ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

export function EmptyState({
  icon: Icon,
  title,
  hint,
  action,
  className,
}: {
  icon: LucideIcon;
  title: string;
  hint?: string;
  action?: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn('flex flex-col items-center justify-center px-6 py-14 text-center', className)}>
      <Icon className="size-8 text-subtle" aria-hidden />
      <p className="mt-4 font-medium">{title}</p>
      {hint ? <p className="mt-1 max-w-sm text-muted text-sm">{hint}</p> : null}
      {action ? <div className="mt-5">{action}</div> : null}
    </div>
  );
}

export function ErrorState({
  message,
  onRetry,
  className,
}: {
  message: string;
  onRetry?: () => void;
  className?: string;
}) {
  return (
    <div
      role="alert"
      className={cn('flex flex-col items-center justify-center gap-3 px-6 py-10 text-center', className)}
    >
      <AlertCircle className="size-6 text-danger" aria-hidden />
      <p className="text-sm">{message}</p>
      {onRetry ? (
        <Button variant="secondary" size="sm" onClick={onRetry}>
          Retry
        </Button>
      ) : null}
    </div>
  );
}

export function StaleNotice({
  children,
  tone = 'warning',
  action,
}: {
  children: ReactNode;
  tone?: 'warning' | 'danger';
  action?: ReactNode;
}) {
  return (
    <div
      className={cn(
        'flex items-start gap-3 rounded-md px-3 py-2.5 text-sm',
        tone === 'warning' ? 'bg-warning-subtle' : 'bg-danger-subtle',
      )}
    >
      <TriangleAlert
        className={cn('mt-0.5 size-4 shrink-0', tone === 'warning' ? 'text-warning' : 'text-danger')}
        aria-hidden
      />
      <div className="min-w-0 flex-1">{children}</div>
      {action}
    </div>
  );
}
