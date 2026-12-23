import { STAGE_LABELS, type Stage } from '@shared/constants';
import {
  Archive,
  FlaskConical,
  Globe,
  Hammer,
  Lightbulb,
  type LucideIcon,
  Rocket,
  Wrench,
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { cn } from '@/lib/utils';

// Stage is neutral and must never look like a status (DESIGN §7.2).
export const STAGE_ICONS: Record<Stage, LucideIcon> = {
  idea: Lightbulb,
  development: Hammer,
  mvp: Rocket,
  beta: FlaskConical,
  production: Globe,
  maintenance: Wrench,
  archived: Archive,
};

export function StageBadge({ stage, className }: { stage: Stage; className?: string }) {
  const Icon = STAGE_ICONS[stage];
  return (
    <Badge className={cn('border border-border text-muted', className)}>
      <Icon aria-hidden />
      {STAGE_LABELS[stage]}
    </Badge>
  );
}
