import { Link } from 'react-router';
import { cn } from '@/lib/utils';

/** The pulse glyph from the favicon, drawn with tokens so it follows the theme. */
export function BrandMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" className={cn('size-8 shrink-0', className)} aria-hidden>
      <rect width="32" height="32" rx="8" className="fill-surface-raised stroke-border" strokeWidth="1" />
      <path
        d="M5 17h5l3-7 5 13 3-6h6"
        fill="none"
        className="stroke-primary"
        strokeWidth="2.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function Wordmark({
  to = '/',
  sub = 'Software Engineer · Web & AI',
  mark,
}: {
  to?: string;
  sub?: string;
  /** Show the brand mark before the name (admin chrome). */
  mark?: boolean;
}) {
  return (
    <Link to={to} className="group flex items-center gap-2.5 rounded-sm leading-tight">
      {mark ? <BrandMark /> : null}
      <span className="flex flex-col">
        <span className="font-semibold text-[15px] tracking-[-0.01em]">Igor Józefowicz</span>
        <span className="text-muted text-xs">{sub}</span>
      </span>
    </Link>
  );
}
