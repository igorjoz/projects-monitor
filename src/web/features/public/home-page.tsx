import { STAGE_LABELS, STAGES, type Stage } from '@shared/constants';
import type { PublicProjectCard as Card, PublicStats, PublicTechnology } from '@shared/schemas/public';
import {
  Check,
  ChevronDown,
  CircleCheck,
  Code2,
  FolderKanban,
  GitCommitHorizontal,
  SearchX,
  Sparkles,
} from 'lucide-react';
import { useEffect, useMemo } from 'react';
import { useSearchParams } from 'react-router';
import { PublicProjectCard } from '@/components/public-project-card';
import { RelativeTime } from '@/components/relative-time';
import { STAGE_ICONS } from '@/components/stage-badge';
import { StatCard } from '@/components/stat-card';
import { EmptyState, ErrorState } from '@/components/states';
import { TechIcon } from '@/components/tech-badge';
import { Button } from '@/components/ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/menu';
import { Skeleton } from '@/components/ui/misc';
import { errorMessage } from '@/lib/api';
import { cn } from '@/lib/utils';
import { usePublicProjects, usePublicStats, usePublicTechnologies } from './hooks';

export const PUBLIC_TITLE = 'Igor Józefowicz — Projects';

/** Filter state lives in the URL: `?stage=production&tech=react,typescript` (DESIGN §10.1). */
export function useProjectFilters() {
  const [params, setParams] = useSearchParams();
  const rawStage = params.get('stage');
  const stage = rawStage && (STAGES as readonly string[]).includes(rawStage) ? (rawStage as Stage) : null;
  const tech = useMemo(
    () =>
      (params.get('tech') ?? '')
        .split(',')
        .map((t) => t.trim())
        .filter(Boolean),
    [params],
  );
  const update = (next: { stage?: Stage | null; tech?: string[] }) => {
    const p = new URLSearchParams(params);
    if (next.stage !== undefined) {
      if (next.stage) p.set('stage', next.stage);
      else p.delete('stage');
    }
    if (next.tech !== undefined) {
      if (next.tech.length) p.set('tech', next.tech.join(','));
      else p.delete('tech');
    }
    setParams(p, { replace: true, preventScrollReset: true });
  };
  return { stage, tech, update, active: stage !== null || tech.length > 0 };
}

/** Stage must match; every selected technology must be in the card's stack. Hidden fields never match. */
export function filterCards(cards: Card[], stage: Stage | null, tech: string[]): Card[] {
  return cards.filter((c) => {
    if (stage && c.stage !== stage) return false;
    if (tech.length) {
      const slugs = new Set((c.technologies ?? []).map((t) => t.slug));
      if (!tech.every((t) => slugs.has(t))) return false;
    }
    return true;
  });
}

/** The featured card: the first production project in order (DESIGN §6.4). It moves to the front. */
export function withFeatured(cards: Card[]): { cards: Card[]; featured: string | null } {
  const i = cards.findIndex((c) => c.stage === 'production');
  if (i < 0) return { cards, featured: null };
  const f = cards[i]!;
  return { cards: [f, ...cards.slice(0, i), ...cards.slice(i + 1)], featured: f.slug };
}

function StatsStrip({ stats }: { stats: PublicStats | undefined }) {
  if (!stats) {
    return (
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        {[0, 1, 2, 3].map((i) => (
          <Skeleton key={i} className="h-[124px] rounded-xl" />
        ))}
      </div>
    );
  }
  const sc = stats.statusCounts;
  const monitored = sc ? sc.operational + sc.degraded + sc.down : 0;
  // A stat whose data isn't exposed is omitted; the rest widen to fill the row.
  return (
    <div className="grid grid-cols-2 gap-4 lg:flex">
      <StatCard className="lg:flex-1" label="Projects" value={stats.projectCount} icon={FolderKanban} />
      {sc ? (
        <StatCard
          className="lg:flex-1"
          label="Operational"
          icon={CircleCheck}
          value={
            <>
              {sc.operational}
              <span className="text-muted"> / {monitored}</span>
            </>
          }
        />
      ) : null}
      <StatCard className="lg:flex-1" label="Technologies" value={stats.technologyCount} icon={Code2} />
      {stats.lastCommitAt !== undefined ? (
        <StatCard
          className="lg:flex-1"
          label="Last commit"
          icon={GitCommitHorizontal}
          value={
            <RelativeTime
              t={stats.lastCommitAt}
              className="block text-xl leading-10 sm:text-2xl sm:leading-[44px]"
            />
          }
        />
      ) : null}
    </div>
  );
}

function StageChips({
  stages,
  value,
  onChange,
}: {
  stages: Stage[];
  value: Stage | null;
  onChange(s: Stage | null): void;
}) {
  const chip = (active: boolean) =>
    cn(
      'inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full border px-3 text-sm transition-colors duration-150',
      active
        ? 'border-primary bg-primary-subtle text-foreground'
        : 'border-border text-muted hover:border-border-strong hover:text-foreground',
    );
  return (
    <fieldset className="-mx-4 flex min-w-0 gap-2 overflow-x-auto px-4 sm:mx-0 sm:flex-wrap sm:px-0">
      <legend className="sr-only">Filter by stage</legend>
      <button
        type="button"
        className={chip(value === null)}
        aria-pressed={value === null}
        onClick={() => onChange(null)}
      >
        All
      </button>
      {stages.map((s) => {
        const Icon = STAGE_ICONS[s];
        return (
          <button
            key={s}
            type="button"
            className={chip(value === s)}
            aria-pressed={value === s}
            onClick={() => onChange(value === s ? null : s)}
          >
            <Icon className="size-3.5" aria-hidden />
            {STAGE_LABELS[s]}
          </button>
        );
      })}
    </fieldset>
  );
}

function TechFilter({
  techs,
  value,
  onChange,
}: {
  techs: PublicTechnology[];
  value: string[];
  onChange(v: string[]): void;
}) {
  if (techs.length === 0) return null;
  const toggle = (slug: string) =>
    onChange(value.includes(slug) ? value.filter((t) => t !== slug) : [...value, slug]);
  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button variant="secondary" size="sm" className={cn('shrink-0', value.length && 'border-primary')}>
          Tech{value.length ? ` · ${value.length}` : ''}
          <ChevronDown className="text-muted" />
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="max-h-80 w-64 overflow-y-auto p-1">
        <ul aria-label="Filter by technology">
          {techs.map((t) => {
            const on = value.includes(t.slug);
            return (
              <li key={t.slug}>
                <button
                  type="button"
                  role="menuitemcheckbox"
                  aria-checked={on}
                  onClick={() => toggle(t.slug)}
                  className="flex w-full items-center gap-2 rounded-sm px-2 py-1.5 text-left text-sm hover:bg-surface-sunken"
                >
                  <TechIcon tech={t} className="size-4" />
                  <span className="flex-1">{t.name}</span>
                  {on ? <Check className="size-4 text-primary" aria-hidden /> : null}
                </button>
              </li>
            );
          })}
        </ul>
      </PopoverContent>
    </Popover>
  );
}

function GridSkeleton() {
  return (
    <div className="grid grid-cols-1 gap-4 md:grid-cols-6 lg:grid-cols-12">
      {[8, 4, 4, 4, 4].map((span, i) => (
        <Skeleton
          // biome-ignore lint/suspicious/noArrayIndexKey: static placeholders
          key={i}
          className={cn(
            'h-56 rounded-xl md:col-span-3',
            span === 8 ? 'md:col-span-6 lg:col-span-8' : 'lg:col-span-4',
          )}
        />
      ))}
    </div>
  );
}

/** Public dashboard (DESIGN §10.1). */
export function HomePage() {
  const projects = usePublicProjects();
  const stats = usePublicStats();
  const techs = usePublicTechnologies();
  const filters = useProjectFilters();

  useEffect(() => {
    document.title = PUBLIC_TITLE;
  }, []);

  const all = projects.data ?? [];
  const presentStages = STAGES.filter((s) => all.some((c) => c.stage === s));
  const filtered = filterCards(all, filters.stage, filters.tech);
  const { cards, featured } = withFeatured(filtered);

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-14 pt-10 sm:pt-16">
      <section className="relative max-w-2xl">
        <div
          aria-hidden
          className="pointer-events-none absolute -top-24 -left-24 -z-10 size-[420px] rounded-full bg-primary opacity-[0.05] blur-3xl"
        />
        <p className="font-mono text-muted text-xs tracking-[0.08em]">01 — LIVE PORTFOLIO</p>
        <h1 className="mt-4 font-semibold text-[40px] leading-[1.1] tracking-[-0.02em] sm:text-[56px]">
          Always building.
        </h1>
        <p className="mt-4 max-w-[60ch] text-lg text-muted">
          A live view of the things I'm making: what they're built with, where they are, and whether they're
          up right now.
        </p>
      </section>

      {stats.isError ? null : <StatsStrip stats={stats.data} />}

      <section className="grid grid-cols-[minmax(0,1fr)] gap-6" aria-labelledby="projects-heading">
        <div className="grid grid-cols-[minmax(0,1fr)] gap-4">
          <p id="projects-heading" className="font-mono text-muted text-xs tracking-[0.08em]">
            02 — PROJECTS
          </p>
          {all.length ? (
            <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
              <StageChips
                stages={presentStages}
                value={filters.stage}
                onChange={(stage) => filters.update({ stage })}
              />
              <div className="flex items-center gap-3">
                <span className="text-muted text-sm" aria-live="polite">
                  {filtered.length} {filtered.length === 1 ? 'project' : 'projects'}
                </span>
                {filters.active ? (
                  <Button variant="link" size="sm" onClick={() => filters.update({ stage: null, tech: [] })}>
                    Clear filters
                  </Button>
                ) : null}
                <TechFilter
                  techs={techs.data ?? []}
                  value={filters.tech}
                  onChange={(tech) => filters.update({ tech })}
                />
              </div>
            </div>
          ) : null}
        </div>

        {projects.isPending ? (
          <GridSkeleton />
        ) : projects.isError ? (
          <ErrorState
            className="rounded-xl border border-border"
            message={errorMessage(projects.error)}
            onRetry={() => projects.refetch()}
          />
        ) : all.length === 0 ? (
          <div className="rounded-xl border border-border border-dashed">
            <EmptyState icon={Sparkles} title="Nothing to show yet" hint="Projects will appear here soon." />
          </div>
        ) : cards.length === 0 ? (
          <div className="rounded-xl border border-border border-dashed">
            <EmptyState
              icon={SearchX}
              title="No projects match these filters"
              action={
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => filters.update({ stage: null, tech: [] })}
                >
                  Clear filters
                </Button>
              }
            />
          </div>
        ) : (
          <ul className="grid grid-cols-1 gap-4 md:grid-cols-6 lg:grid-cols-12">
            {cards.map((c) => {
              const isFeatured = c.slug === featured;
              return (
                <li
                  key={c.slug}
                  className={cn(isFeatured ? 'md:col-span-6 lg:col-span-8' : 'md:col-span-3 lg:col-span-4')}
                >
                  <PublicProjectCard card={c} featured={isFeatured} />
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
}
