import { ArrowRightLeft, CircleCheck, CircleX, type LucideIcon } from 'lucide-react';
import { Badge } from '@/components/ui/badge';

const HTTP_CLASS: { min: number; label: string; icon: LucideIcon; cls: string }[] = [
  { min: 500, label: 'Server error', icon: CircleX, cls: 'bg-danger-subtle text-danger' },
  { min: 400, label: 'Client error', icon: CircleX, cls: 'bg-danger-subtle text-danger' },
  { min: 300, label: 'Redirect', icon: ArrowRightLeft, cls: 'bg-primary-subtle text-info' },
  { min: 200, label: 'OK', icon: CircleCheck, cls: 'bg-success-subtle text-success' },
];

/** HTTP code as a badge: icon + code + class label + color (never color alone). */
export function HttpStatusBadge({ code }: { code: number | null }) {
  const c = code === null ? undefined : HTTP_CLASS.find((k) => code >= k.min);
  if (code === null || !c) return <span className="font-mono tnum">{code ?? '—'}</span>;
  const Icon = c.icon;
  return (
    <Badge className={c.cls}>
      <Icon aria-hidden />
      <span className="font-mono tnum">{code}</span>
      <span className="opacity-80">{c.label}</span>
    </Badge>
  );
}
