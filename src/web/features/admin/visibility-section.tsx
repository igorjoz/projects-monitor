import type { VisibilityField } from '@shared/constants';
import type { GithubDto, PublicPreviewDto } from '@shared/types';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { EyeOff, TriangleAlert } from 'lucide-react';
import { useEffect, useState } from 'react';
import { PublicProjectCard } from '@/components/public-project-card';
import { Label } from '@/components/ui/label';
import { Skeleton } from '@/components/ui/misc';
import { Switch } from '@/components/ui/switch';
import { api } from '@/lib/api';
import { qk } from '@/lib/query';
import { cn } from '@/lib/utils';

export type Visibility = Record<VisibilityField, boolean>;

const GROUPS: { title: string; fields: [VisibilityField, string][] }[] = [
  {
    title: 'Identity',
    fields: [
      ['showLogo', 'Logo'],
      ['showName', 'Name'],
      ['showDescription', 'Description'],
      ['showAppUrl', 'App URL'],
    ],
  },
  {
    title: 'Project',
    fields: [
      ['showStack', 'Stack'],
      ['showStage', 'Stage'],
    ],
  },
  {
    title: 'Monitoring',
    fields: [
      ['showStatus', 'Status'],
      ['showUptime', 'Uptime history'],
      ['showResponseTime', 'Response time'],
    ],
  },
  {
    title: 'GitHub',
    fields: [
      ['showLastCommitTime', 'Last commit time'],
      ['showLastCommitMessage', 'Last commit message'],
      ['showRepoLink', 'Repository link'],
    ],
  },
];

/** Why the repository can't be linked publicly (ROADMAP §7.3), or null when it can. */
export function repoLinkBlocked(github: GithubDto | null): string | null {
  if (!github) return 'No repository linked.';
  if (github.isPrivate === null) return 'Repository visibility is known after the first sync.';
  if (github.isPrivate) return 'Repository is private.';
  return null;
}

/** Editor section 07 (DESIGN §10.5): the master switch and the per-field flags. */
export function VisibilitySection({
  isPublic,
  visibility,
  github,
  onPublicChange,
  onFlagChange,
}: {
  isPublic: boolean;
  visibility: Visibility;
  /** The saved repository, when it is still the one in the form. */
  github: GithubDto | null;
  onPublicChange(v: boolean): void;
  onFlagChange(f: VisibilityField, v: boolean): void;
}) {
  const blocked = repoLinkBlocked(github);
  const privateRepo = github !== null && github.isPrivate !== false;
  return (
    <div className="grid gap-5">
      <div className="flex items-start justify-between gap-4">
        <div className="grid gap-0.5">
          <Label htmlFor="isPublic">Public</Label>
          <p className="text-muted text-xs">
            {isPublic ? 'Shown on the public dashboard.' : 'Private projects are never shown publicly.'}
          </p>
        </div>
        <Switch id="isPublic" checked={isPublic} onCheckedChange={onPublicChange} />
      </div>
      <div className={cn('grid gap-5 sm:grid-cols-2', !isPublic && 'opacity-60')}>
        {GROUPS.map((g) => (
          <fieldset key={g.title} className="grid content-start gap-2" disabled={!isPublic}>
            <legend className="mb-1 font-medium text-muted text-xs tracking-[0.01em]">{g.title}</legend>
            {g.fields.map(([f, label]) => {
              const disabled = f === 'showRepoLink' && blocked !== null;
              const checked = visibility[f] && !disabled;
              const hint =
                f === 'showRepoLink' && blocked
                  ? blocked
                  : f === 'showLastCommitMessage' && checked && privateRepo
                    ? 'Commit messages from private repositories may reveal internal details.'
                    : null;
              return (
                <div key={f} className="grid gap-0.5">
                  <label
                    className={cn(
                      'inline-flex w-fit items-center gap-2 text-sm',
                      disabled ? 'cursor-not-allowed text-muted' : 'cursor-pointer',
                    )}
                  >
                    <input
                      type="checkbox"
                      className="size-4 accent-primary"
                      checked={checked}
                      disabled={disabled || !isPublic}
                      onChange={(e) => onFlagChange(f, e.target.checked)}
                    />
                    {label}
                  </label>
                  {hint ? (
                    <p
                      className={cn(
                        'ml-6 text-xs',
                        f === 'showLastCommitMessage'
                          ? 'inline-flex items-center gap-1 text-warning'
                          : 'text-muted',
                      )}
                    >
                      {f === 'showLastCommitMessage' ? (
                        <TriangleAlert className="size-3" aria-hidden />
                      ) : null}
                      {hint}
                    </p>
                  ) : null}
                </div>
              );
            })}
          </fieldset>
        ))}
      </div>
    </div>
  );
}

function useDebounced<T>(value: T, ms: number): T {
  const [v, setV] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setV(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return v;
}

export interface PreviewCandidate extends Partial<Visibility> {
  isPublic: boolean;
  nameOverride: string;
  descriptionOverride: string;
}

/**
 * Live public card preview (DESIGN §10.5). The unsaved form state goes to the server, which runs
 * the public builder on a merged copy (nothing is saved), so the card is exactly what visitors get.
 */
export function PublicPreviewPanel({
  projectId,
  candidate,
}: {
  projectId: number;
  candidate: PreviewCandidate;
}) {
  const debounced = useDebounced(candidate, 300);
  const q = useQuery({
    queryKey: [...qk.publicPreview(projectId), debounced],
    queryFn: () => api.post<PublicPreviewDto>(`/api/admin/projects/${projectId}/public-preview`, debounced),
    placeholderData: keepPreviousData,
    retry: false,
  });
  const data = q.data;
  return (
    <aside aria-labelledby="preview-heading" className="grid gap-3">
      <h2 id="preview-heading" className="font-mono text-muted text-xs tracking-[0.08em]">
        PUBLIC CARD PREVIEW
      </h2>
      {q.isPending ? (
        <Skeleton className="h-56 rounded-xl" />
      ) : q.isError || !data ? (
        <p className="rounded-xl border border-border border-dashed px-4 py-8 text-center text-muted text-sm">
          Preview unavailable. Check the form for errors.
        </p>
      ) : data.card ? (
        <div className={cn('transition-opacity duration-150', q.isPlaceholderData && 'opacity-60')}>
          <PublicProjectCard card={data.card} linked={false} />
        </div>
      ) : (
        <div className="flex flex-col items-center gap-2 rounded-xl border border-border border-dashed px-4 py-8 text-center">
          <EyeOff className="size-5 text-subtle" aria-hidden />
          <p className="text-sm">Private · not visible</p>
        </div>
      )}
      {data?.warnings.filter((w) => w !== 'This project is private.').length ? (
        <ul className="grid gap-1.5">
          {data.warnings
            .filter((w) => w !== 'This project is private.')
            .map((w) => (
              <li key={w} className="flex items-start gap-2 rounded-md bg-warning-subtle px-3 py-2 text-xs">
                <TriangleAlert className="mt-px size-3.5 shrink-0 text-warning" aria-hidden />
                {w}
              </li>
            ))}
        </ul>
      ) : null}
    </aside>
  );
}
