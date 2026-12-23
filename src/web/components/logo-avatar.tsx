import { initialsOf } from '@shared/format';
import { Box } from 'lucide-react';
import { useState } from 'react';
import { cn } from '@/lib/utils';

export { initialsOf };

// Initials palette: the only hex values allowed outside globals.css (DESIGN §7.5).
const INITIALS_PALETTE = [
  { dark: '#3B3F8F', light: '#E0E3FF' },
  { dark: '#1E5E5A', light: '#D5F3EF' },
  { dark: '#4C3A7A', light: '#ECE3FF' },
  { dark: '#334155', light: '#E2E8F0' },
  { dark: '#6B4E16', light: '#FDF0D5' },
  { dark: '#6E2E43', light: '#FCE4EA' },
];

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
  alt = '',
  className,
}: {
  name: string;
  /** Stable seed for the color (the slug). */
  seed: string;
  src?: string | null;
  size?: keyof typeof SIZES;
  /** Public card with the name hidden: neutral glyph, no initials. */
  hidden?: boolean;
  /** The project name when it isn't rendered next to the logo; "" (decorative) otherwise (DESIGN §7.5). */
  alt?: string;
  className?: string;
}) {
  // A logo that fails to load (deleted, offline) falls back to initials instead of a broken image.
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const base = cn(
    'relative inline-flex shrink-0 items-center justify-center overflow-hidden rounded-md border border-border font-semibold',
    SIZES[size],
    className,
  );
  if (src && src !== failedSrc) {
    return (
      // 12% inset on each side (DESIGN §7.5). Percentage padding would follow the parent's width,
      // so the image is sized relative to the avatar instead.
      <span className={cn(base, 'bg-surface-raised')}>
        <img
          src={src}
          alt={alt}
          className="size-[76%] object-contain"
          loading="lazy"
          decoding="async"
          onError={() => setFailedSrc(src)}
        />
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
      {...(alt ? { role: 'img', 'aria-label': alt } : { 'aria-hidden': true })}
    >
      <span className="absolute inset-0 bg-[var(--logo-bg-light)] dark:bg-[var(--logo-bg-dark)]" />
      <span className="relative">{initialsOf(name)}</span>
    </span>
  );
}
