import { MONITOR_STATUS_LABELS, type MonitorStatus } from '@shared/constants';
import {
  CircleCheck,
  CircleDashed,
  CircleMinus,
  CirclePause,
  CircleX,
  type LucideIcon,
  TriangleAlert,
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { cn } from '@/lib/utils';

// Icon + label + color for every status (DESIGN §7.1).
const STYLES: Record<MonitorStatus, { icon: LucideIcon; badge: string; dot: string }> = {
  operational: { icon: CircleCheck, badge: 'bg-success-subtle text-success', dot: 'bg-success' },
  degraded: { icon: TriangleAlert, badge: 'bg-warning-subtle text-warning', dot: 'bg-warning' },
  down: { icon: CircleX, badge: 'bg-danger-subtle text-danger', dot: 'bg-danger animate-status-pulse' },
  pending: { icon: CircleDashed, badge: 'bg-primary-subtle text-info', dot: 'bg-info' },
  paused: { icon: CirclePause, badge: 'bg-surface-raised text-muted', dot: 'bg-muted' },
  not_monitored: {
    icon: CircleMinus,
    badge: 'border border-border text-subtle',
    dot: 'border border-subtle bg-transparent',
  },
};

export function StatusBadge({
  status,
  verifying,
  dot,
  className,
}: {
  status: MonitorStatus;
  verifying?: boolean;
  /** Leading live dot (details header). It pulses only when `down`. */
  dot?: boolean;
  className?: string;
}) {
  const s = STYLES[status];
  const Icon = s.icon;
  const label = MONITOR_STATUS_LABELS[status];
  return (
    <Badge className={cn(s.badge, className)}>
      {dot ? <StatusDot status={status} className="size-1.5" /> : null}
      <Icon aria-hidden />
      <span>{label}</span>
      {verifying && status !== 'down' ? <span className="text-muted">· verifying</span> : null}
    </Badge>
  );
}

export function StatusDot({ status, className }: { status: MonitorStatus; className?: string }) {
  return (
    <span
      aria-hidden
      className={cn('inline-block size-2 shrink-0 rounded-full', STYLES[status].dot, className)}
    />
  );
}

export function statusIcon(status: MonitorStatus) {
  return STYLES[status].icon;
}
