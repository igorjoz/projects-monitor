import { Box } from 'lucide-react';
import { cn } from '@/lib/utils';

// Initials palette: the only hex values allowed outside globals.css (DESIGN §7.5).
const INITIALS_PALETTE = [
  { dark: '#3B3F8F', light: '#E0E3FF' },
  { dark: '#1E5E5A', light: '#D5F3EF' },
  { dark: '#4C3A7A', light: '#ECE3FF' },
  { dark: '#334155', light: '#E2E8F0' },
  { dark: '#6B4E16', light: '#FDF0D5' },
  { dark: '#6E2E43', light: '#FCE4EA' },
];

/** "igorjoz.com", "www.my-app.dev": a single token made of dot-separated labels. */
const DOMAIN_LIKE = /^[\p{L}\p{N}-]+(\.[\p{L}\p{N}-]+)+$/u;

export function initialsOf(name: string): string {
  let source = name.trim();
  // A domain-like name loses its TLD and a leading "www", so "igorjoz.com" → "I", not "IC".
  if (DOMAIN_LIKE.test(source)) {
    const labels = source.split('.');
    labels.pop();
    if (labels.length > 1 && labels[0]!.toLowerCase() === 'www') labels.shift();
    source = labels.join(' ');
  }
  const words = source
    .replace(/[^\p{L}\p{N}\s-]/gu, ' ')
    .split(/[\s-]+/)
    .filter(Boolean);
  if (words.length === 0) return '?';
  if (words.length === 1) return words[0]!.slice(0, 1).toUpperCase();
  return (words[0]![0]! + words[1]![0]!).toUpperCase();
}

function hash(s: string) {
  let h = 0;
  for (const ch of s) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return h;
}

const SIZES = {
  24: 'size-6 text-[10px]',
  32: 'size-8 text-xs',
  40: 'size-10 text-sm',
  48: 'size-12 text-base',
  72: 'size-[72px] text-2xl',
};

export function LogoAvatar({
  name,
  seed,
  src,
  size = 40,
  hidden,
  className,
}: {
  name: string;
  /** Stable seed for the color (the slug). */
  seed: string;
  src?: string | null;
  size?: keyof typeof SIZES;
  /** Public card with the name hidden: neutral glyph, no initials. */
  hidden?: boolean;
  className?: string;
}) {
  const base = cn(
    'relative inline-flex shrink-0 items-center justify-center overflow-hidden rounded-md border border-border font-semibold',
    SIZES[size],
    className,
  );
  if (src) {
    return (
      <span className={cn(base, 'bg-surface-raised p-[12%]')}>
        <img src={src} alt="" className="size-full object-contain" />
      </span>
    );
  }
  if (hidden) {
    return (
      <span className={cn(base, 'bg-surface-raised text-muted')}>
        <Box className="size-1/2" aria-hidden />
      </span>
    );
  }
  const color = INITIALS_PALETTE[hash(seed) % INITIALS_PALETTE.length]!;
  return (
    <span
      className={cn(base, 'text-foreground')}
      style={{ ['--logo-bg-dark' as string]: color.dark, ['--logo-bg-light' as string]: color.light }}
      aria-hidden
    >
      <span className="absolute inset-0 bg-[var(--logo-bg-light)] dark:bg-[var(--logo-bg-dark)]" />
      <span className="relative">{initialsOf(name)}</span>
    </span>
  );
}
