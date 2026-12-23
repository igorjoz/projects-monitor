import { formatMs, formatUptime } from '@shared/format';
import type { PublicProjectCard as Card } from '@shared/schemas/public';
import { hostnameOf } from '@shared/url';
import { ArrowUpRight } from 'lucide-react';
import { Link } from 'react-router';
import { MiniUptimeBar } from '@/components/charts/uptime-bar';
import { LogoAvatar } from '@/components/logo-avatar';
import { RelativeTime } from '@/components/relative-time';
import { StageBadge } from '@/components/stage-badge';
import { StatusBadge } from '@/components/status/status-badge';
import { TechList } from '@/components/tech-badge';
import { cn } from '@/lib/utils';

export const UNNAMED = 'Unnamed project';

/** Avatar for a public card: the image, initials, a neutral glyph when the name is hidden, or nothing. */
export function PublicLogo({ card, size }: { card: Card; size: 48 | 72 }) {
  if (card.logo?.url)
    return <LogoAvatar name={card.name ?? UNNAMED} seed={card.slug} src={card.logo.url} size={size} />;
  if (card.logo?.initials)
    return <LogoAvatar name={card.name ?? card.logo.initials} seed={card.slug} size={size} />;
  // No logo and no name: a neutral glyph (initials would leak the name). With a name, show_logo is off.
  if (!card.name) return <LogoAvatar name="" seed={card.slug} size={size} hidden />;
  return null;
}

/**
 * The public project card (DESIGN §7.3). The editor's live preview renders this same component
 * with the server-built DTO, so the preview matches the public page exactly.
 * Hidden fields collapse: nothing says "Hidden".
 */
export function PublicProjectCard({
  card,
  featured,
  linked = true,
  className,
}: {
  card: Card;
  featured?: boolean;
  /** Stretched link to /p/:slug (off in the editor preview). */
  linked?: boolean;
  className?: string;
}) {
  const archived = card.stage === 'archived';
  const name = card.name ?? UNNAMED;
  const hasUptime = card.uptime30d !== undefined || card.uptimeDays !== undefined;
  const hasFooter =
    hasUptime ||
    card.lastCommitAt !== undefined ||
    card.appUrl !== undefined ||
    card.lastResponseMs !== undefined;
  return (
    <article
      className={cn(
        'group relative flex h-full flex-col gap-4 rounded-xl border border-border bg-surface p-5 transition-colors duration-150 hover:border-border-strong sm:p-6',
        className,
      )}
    >
      <header className="flex items-start gap-3">
        <span className={cn(archived && 'opacity-70')}>
          <PublicLogo card={card} size={48} />
        </span>
        <div className="grid min-w-0 flex-1 gap-1.5">
          <h3
            className={cn(
              'truncate font-semibold text-[17px] leading-6 transition-colors duration-150 group-hover:text-primary',
              !card.name && 'text-muted',
              archived && 'opacity-70',
            )}
          >
            {linked ? (
              <Link to={`/p/${card.slug}`} className="after:absolute after:inset-0 after:rounded-xl">
                {name}
              </Link>
            ) : (
              name
            )}
          </h3>
          {card.stage ? <StageBadge stage={card.stage} className="w-fit" /> : null}
        </div>
        {card.status ? <StatusBadge status={card.status} className="shrink-0" /> : null}
      </header>

      {card.description ? (
        <p className={cn('text-muted text-sm leading-6', featured ? 'line-clamp-4' : 'line-clamp-3')}>
          {card.description}
        </p>
      ) : null}

      {card.technologies?.length ? (
        <div className="relative z-10 w-fit">
          <TechList techs={card.technologies} max={featured ? 6 : 4} />
        </div>
      ) : null}

      {featured && card.lastCommitMessage ? (
        <p className="truncate font-mono text-muted text-xs" title={card.lastCommitMessage}>
          “{card.lastCommitMessage}”
        </p>
      ) : null}

      {hasFooter ? (
        <footer className="mt-auto grid gap-3 border-border border-t pt-4 text-sm">
          {hasUptime ? (
            <div className="grid gap-2">
              <span className="font-mono text-xs tnum">
                {formatUptime(card.uptime30d ?? null)} <span className="text-muted">· 30d</span>
              </span>
              {card.uptimeDays?.length ? (
                <MiniUptimeBar
                  days={card.uptimeDays}
                  label={`30-day uptime ${formatUptime(card.uptime30d ?? null)}`}
                  className={featured ? 'h-5' : undefined}
                />
              ) : null}
            </div>
          ) : null}
          <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 text-muted text-xs">
            <span className="flex flex-wrap gap-x-4 gap-y-1">
              {card.lastCommitAt !== undefined ? (
                <span>
                  Last commit <RelativeTime t={card.lastCommitAt} />
                </span>
              ) : null}
              {card.lastResponseMs !== undefined ? (
                <span className="font-mono tnum">
                  {card.lastResponseMs === null ? '—' : formatMs(card.lastResponseMs)}
                </span>
              ) : null}
            </span>
            {card.appUrl ? (
              <a
                href={card.appUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="relative z-10 inline-flex items-center gap-0.5 rounded-sm text-foreground hover:text-primary"
              >
                {hostnameOf(card.appUrl)}
                <ArrowUpRight className="size-3.5" aria-hidden />
                <span className="sr-only"> (opens in a new tab)</span>
              </a>
            ) : null}
          </div>
        </footer>
      ) : null}
    </article>
  );
}
