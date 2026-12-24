import {
  ADMIN_PROJECT_SORT_LABELS,
  ADMIN_PROJECT_SORTS,
  type AdminProjectSort,
  MONITOR_STATUS_LABELS,
  MONITOR_STATUSES,
  type MonitorStatus,
  PROJECT_VISIBILITIES,
  type ProjectVisibility,
  STAGE_LABELS,
  STAGES,
  type Stage,
} from '@shared/constants';
import { Check, ChevronDown, LayoutGrid, Search, Table2, X } from 'lucide-react';
import { type ReactNode, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router';
import { TechIcon } from '@/components/tech-badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/menu';
import { Select } from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';
import { useDebounced } from '@/lib/use-debounced';
import { cn } from '@/lib/utils';
import { type ProjectListFilters, useTechnologies } from './hooks';

const csv = <T extends string>(raw: string | null, allowed?: readonly T[]): T[] =>
  (raw ?? '')
    .split(',')
    .map((v) => v.trim())
    .filter((v): v is T => v !== '' && (!allowed || (allowed as readonly string[]).includes(v)));

/**
 * Dashboard filters live in the URL (DESIGN §10.3): `?q=&stage=&status=&visibility=&tech=&sort=&archived=1`.
 * Unknown values are dropped, so a hand-edited URL never breaks the list request.
 */
export function useDashboardFilters() {
  const [params, setParams] = useSearchParams();
  const filters = useMemo<
    Required<Omit<ProjectListFilters, 'sort'>> & { sort: AdminProjectSort | undefined }
  >(() => {
    const sort = params.get('sort');
    return {
      q: params.get('q') ?? '',
      stage: csv<Stage>(params.get('stage'), STAGES),
      status: csv<MonitorStatus>(params.get('status'), MONITOR_STATUSES),
      visibility: csv<ProjectVisibility>(params.get('visibility'), PROJECT_VISIBILITIES),
      tech: csv<string>(params.get('tech')).slice(0, 30),
      sort:
        sort && (ADMIN_PROJECT_SORTS as readonly string[]).includes(sort)
          ? (sort as AdminProjectSort)
          : undefined,
      includeArchived: params.get('archived') === '1',
    };
  }, [params]);

  const update = (next: Partial<ProjectListFilters>) => {
    setParams(
      (cur) => {
        const p = new URLSearchParams(cur);
        for (const [k, v] of Object.entries(next)) {
          const key = k === 'includeArchived' ? 'archived' : k;
          const value = Array.isArray(v) ? v.join(',') : typeof v === 'boolean' ? (v ? '1' : '') : (v ?? '');
          if (value) p.set(key, value);
          else p.delete(key);
        }
        return p;
      },
      { replace: true, preventScrollReset: true },
    );
  };

  const active =
    filters.q.trim() !== '' ||
    filters.stage.length > 0 ||
    filters.status.length > 0 ||
    filters.visibility.length > 0 ||
    filters.tech.length > 0;
  const clear = () => update({ q: '', stage: [], status: [], visibility: [], tech: [] });
  return { filters, update, active, clear };
}

export type DashboardView = 'grid' | 'table';
const VIEW_KEY = 'pm-dashboard-view';

/** Grid/table toggle, persisted in localStorage (DESIGN §10.3). */
export function useDashboardView(): [DashboardView, (v: DashboardView) => void] {
  const [view, setView] = useState<DashboardView>(() => {
    try {
      return localStorage.getItem(VIEW_KEY) === 'table' ? 'table' : 'grid';
    } catch {
      return 'grid';
    }
  });
  return [
    view,
    (v) => {
      setView(v);
      try {
        localStorage.setItem(VIEW_KEY, v);
      } catch {
        // Private mode: the choice lasts for this page only.
      }
    },
  ];
}

interface Option<T extends string> {
  value: T;
  label: string;
  icon?: ReactNode;
}

/** A popover multi-select. Values are OR-ed, except technologies (a project must use all of them). */
function MultiFilter<T extends string>({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  options: Option<T>[];
  value: T[];
  onChange(v: T[]): void;
}) {
  const toggle = (v: T) => onChange(value.includes(v) ? value.filter((x) => x !== v) : [...value, v]);
  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button
          variant="secondary"
          size="sm"
          className={cn('shrink-0', value.length > 0 && 'border-primary')}
          aria-label={value.length ? `${label}: ${value.length} selected` : label}
        >
          {label}
          {value.length ? <span className="font-mono text-primary tnum">{value.length}</span> : null}
          <ChevronDown className="text-muted" />
        </Button>
      </PopoverTrigger>
      <PopoverContent align="start" className="max-h-80 w-60 overflow-y-auto p-1">
        <ul aria-label={`Filter by ${label.toLowerCase()}`}>
          {options.map((o) => {
            const on = value.includes(o.value);
            return (
              <li key={o.value}>
                <button
                  type="button"
                  role="menuitemcheckbox"
                  aria-checked={on}
                  onClick={() => toggle(o.value)}
                  className="flex w-full items-center gap-2 rounded-sm px-2 py-1.5 text-left text-sm hover:bg-surface-sunken"
                >
                  {o.icon}
                  <span className="flex-1">{o.label}</span>
                  {on ? <Check className="size-4 text-primary" aria-hidden /> : null}
                </button>
              </li>
            );
          })}
          {options.length === 0 ? (
            <li className="px-2 py-1.5 text-muted text-sm">Nothing to filter by.</li>
          ) : null}
        </ul>
        {value.length ? (
          <div className="border-border border-t p-1">
            <button
              type="button"
              onClick={() => onChange([])}
              className="w-full rounded-sm px-2 py-1.5 text-left text-muted text-sm hover:bg-surface-sunken hover:text-foreground"
            >
              Clear
            </button>
          </div>
        ) : null}
      </PopoverContent>
    </Popover>
  );
}

const STAGE_OPTIONS = STAGES.map((s) => ({ value: s, label: STAGE_LABELS[s] }));
const STATUS_OPTIONS = MONITOR_STATUSES.map((s) => ({ value: s, label: MONITOR_STATUS_LABELS[s] }));
const VISIBILITY_OPTIONS: Option<ProjectVisibility>[] = [
  { value: 'public', label: 'Public' },
  { value: 'private', label: 'Private' },
];
const SORT_OPTIONS = [
  { value: 'default', label: 'Sort: Default' },
  ...ADMIN_PROJECT_SORTS.map((s) => ({ value: s, label: `Sort: ${ADMIN_PROJECT_SORT_LABELS[s]}` })),
];

export function DashboardToolbar({
  state,
  view,
  onViewChange,
}: {
  state: ReturnType<typeof useDashboardFilters>;
  view: DashboardView;
  onViewChange(v: DashboardView): void;
}) {
  const { filters: f, update } = state;
  const techs = useTechnologies();
  const techOptions = useMemo(
    () =>
      (techs.data ?? [])
        .filter((t) => (t.usageCount ?? 0) > 0 || f.tech.includes(t.slug))
        .map((t) => ({ value: t.slug, label: t.name, icon: <TechIcon tech={t} className="size-4" /> })),
    [techs.data, f.tech],
  );

  // Search: typed locally, written to the URL 200 ms after the last keystroke.
  const [q, setQ] = useState(f.q);
  const debounced = useDebounced(q, 200);
  const lastWritten = useRef(f.q);
  // biome-ignore lint/correctness/useExhaustiveDependencies: `update` is new every render; only the debounced value matters.
  useEffect(() => {
    if (debounced !== lastWritten.current) {
      lastWritten.current = debounced;
      update({ q: debounced });
    }
  }, [debounced]);
  // The URL changed elsewhere (Clear filters, back button): follow it.
  useEffect(() => {
    if (f.q !== lastWritten.current) {
      lastWritten.current = f.q;
      setQ(f.q);
    }
  }, [f.q]);

  return (
    <div className="grid gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-0 flex-1 basis-full sm:max-w-sm sm:basis-auto">
          <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-subtle" />
          <Input
            type="search"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Search name, slug or repo"
            aria-label="Search projects"
            className="h-9 w-full pr-8 pl-8"
          />
          {q ? (
            <button
              type="button"
              onClick={() => setQ('')}
              aria-label="Clear search"
              className="absolute top-1/2 right-2 -translate-y-1/2 rounded-sm text-subtle hover:text-foreground"
            >
              <X className="size-4" />
            </button>
          ) : null}
        </div>
        <div className="hidden flex-1 sm:block" />
        <Select
          aria-label="Sort projects"
          value={f.sort ?? 'default'}
          options={SORT_OPTIONS}
          onValueChange={(v) => update({ sort: v === 'default' ? undefined : (v as AdminProjectSort) })}
          className="h-9 w-44"
        />
        <fieldset className="flex rounded-md border border-border p-0.5">
          <legend className="sr-only">View</legend>
          {(
            [
              ['grid', LayoutGrid, 'Grid view'],
              ['table', Table2, 'Table view'],
            ] as const
          ).map(([v, Icon, label]) => (
            <button
              key={v}
              type="button"
              aria-pressed={view === v}
              aria-label={label}
              title={label}
              onClick={() => onViewChange(v)}
              className={cn(
                'inline-flex size-8 items-center justify-center rounded-sm text-muted transition-colors duration-150 hover:text-foreground',
                view === v && 'bg-primary-subtle text-primary hover:text-primary',
              )}
            >
              <Icon className="size-4" aria-hidden />
            </button>
          ))}
        </fieldset>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <MultiFilter
          label="Stage"
          options={STAGE_OPTIONS}
          value={f.stage}
          onChange={(stage) => update({ stage })}
        />
        <MultiFilter
          label="Status"
          options={STATUS_OPTIONS}
          value={f.status}
          onChange={(status) => update({ status })}
        />
        <MultiFilter
          label="Visibility"
          options={VISIBILITY_OPTIONS}
          value={f.visibility}
          onChange={(visibility) => update({ visibility })}
        />
        <MultiFilter
          label="Tech"
          options={techOptions}
          value={f.tech}
          onChange={(tech) => update({ tech })}
        />
        {state.active ? (
          <Button variant="ghost" size="sm" onClick={state.clear}>
            <X /> Clear filters
          </Button>
        ) : null}
        <div className="flex-1" />
        <div className="flex items-center gap-2">
          <Switch
            id="include-archived"
            checked={f.includeArchived}
            onCheckedChange={(includeArchived) => update({ includeArchived })}
          />
          <Label htmlFor="include-archived" className="text-muted">
            Archived
          </Label>
        </div>
      </div>
    </div>
  );
}
