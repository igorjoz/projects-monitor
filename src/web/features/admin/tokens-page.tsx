import { MONITOR_STATUSES, STAGES } from '@shared/constants';
import { useEffect } from 'react';
import { StageBadge } from '@/components/stage-badge';
import { StatusBadge } from '@/components/status/status-badge';
import { Button } from '@/components/ui/button';

// Design-token reference (ROADMAP M0 acceptance): every semantic token, rendered in both themes side by side.
const TOKENS = [
  'background',
  'surface',
  'surface-raised',
  'surface-sunken',
  'border',
  'border-strong',
  'foreground',
  'muted',
  'subtle',
  'primary',
  'primary-hover',
  'primary-foreground',
  'primary-subtle',
  'success',
  'success-subtle',
  'warning',
  'warning-subtle',
  'danger',
  'danger-subtle',
  'info',
  'ring',
  'overlay',
  'chart-line',
  'chart-band',
  'chart-grid',
  'chart-axis',
  'chart-threshold',
];

function Panel({ theme }: { theme: 'dark' | 'light' }) {
  return (
    <div className={`${theme} grid gap-5 rounded-xl border border-border bg-background p-5 text-foreground`}>
      <h2 className="font-semibold text-sm capitalize">{theme}</h2>
      <ul className="grid grid-cols-2 gap-2 sm:grid-cols-3">
        {TOKENS.map((t) => (
          <li key={t} className="flex items-center gap-2 text-xs">
            <span
              className="size-6 shrink-0 rounded-sm border border-border"
              style={{ background: `var(--${t})` }}
              aria-hidden
            />
            <code className="font-mono">{t}</code>
          </li>
        ))}
      </ul>
      <div className="flex flex-wrap gap-2">
        {MONITOR_STATUSES.map((s) => (
          <StatusBadge key={s} status={s} />
        ))}
      </div>
      <div className="flex flex-wrap gap-2">
        {STAGES.map((s) => (
          <StageBadge key={s} stage={s} />
        ))}
      </div>
      <div className="flex flex-wrap gap-2">
        <Button size="sm">Primary</Button>
        <Button size="sm" variant="secondary">
          Secondary
        </Button>
        <Button size="sm" variant="ghost">
          Ghost
        </Button>
        <Button size="sm" variant="destructive">
          Destructive
        </Button>
      </div>
      <p className="font-mono text-2xl tnum">99.95% · 412 ms</p>
    </div>
  );
}

export function TokensPage() {
  useEffect(() => {
    document.title = 'Design tokens — Project Monitor';
  }, []);
  return (
    <div className="grid gap-6">
      <h1 className="font-semibold text-2xl tracking-[-0.01em]">Design tokens</h1>
      <div className="grid gap-6 xl:grid-cols-2">
        <Panel theme="dark" />
        <Panel theme="light" />
      </div>
    </div>
  );
}
