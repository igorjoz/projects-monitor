import { GITHUB_ERROR_KIND_LABELS } from '@shared/constants';
import type { AdminProjectDto, GithubDto } from '@shared/types';
import { ExternalLink, GitBranch, GitCommitHorizontal, Loader2, Lock, RefreshCw } from 'lucide-react';
import { RelativeTime } from '@/components/relative-time';
import { StaleNotice } from '@/components/states';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { useGithubStatus, useSyncNow } from './hooks';

/** One-line problem for compact places such as cards: "GitHub sync failed · rate limited". */
export function githubProblem(g: GithubDto | null): string | null {
  if (g?.syncStatus !== 'error' || !g.syncErrorKind) return null;
  return `GitHub sync failed · ${GITHUB_ERROR_KIND_LABELS[g.syncErrorKind]}`;
}

function errorHint(g: GithubDto): string | null {
  switch (g.syncErrorKind) {
    case 'not_found':
      return 'Repository not found or token has no access.';
    case 'branch_missing':
      return g.defaultBranch
        ? `Branch "${g.trackedBranch ?? g.branchOverride}" doesn't exist. Try the default branch, ${g.defaultBranch}.`
        : "The tracked branch doesn't exist.";
    case 'auth':
      return 'Check GITHUB_TOKEN.';
    default:
      return null;
  }
}

/** StaleNotice for a failed sync (DESIGN §7.10): "GitHub data last updated 3 hours ago. Last sync failed: rate limited." */
export function GithubSyncNotice({
  github: g,
  onRetry,
  retrying,
}: {
  github: GithubDto;
  onRetry?: () => void;
  retrying?: boolean;
}) {
  if (g.syncStatus !== 'error' || !g.syncErrorKind) return null;
  const hint = errorHint(g);
  return (
    <StaleNotice
      action={
        onRetry ? (
          <Button variant="secondary" size="sm" onClick={onRetry} disabled={retrying}>
            {retrying ? <Loader2 className="animate-spin" /> : null} Retry
          </Button>
        ) : null
      }
    >
      {g.lastSyncSuccessAt ? (
        <>
          GitHub data last updated <RelativeTime t={g.lastSyncSuccessAt} />.{' '}
        </>
      ) : (
        'No GitHub data yet. '
      )}
      Last sync failed: {GITHUB_ERROR_KIND_LABELS[g.syncErrorKind]}.{hint ? ` ${hint}` : ''}
    </StaleNotice>
  );
}

export function RepoLabel({ github: g }: { github: GithubDto }) {
  const label = `${g.owner}/${g.repo}`;
  return (
    <span className="inline-flex min-w-0 items-center gap-1.5 font-mono text-xs">
      {g.isPrivate !== false ? (
        <Lock
          className="size-3.5 shrink-0 text-muted"
          aria-label={g.isPrivate ? 'Private repository' : 'Visibility unknown until the first sync'}
        />
      ) : null}
      {g.htmlUrl ? (
        <a
          href={g.htmlUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex min-w-0 items-center gap-1 hover:text-primary"
        >
          <span className="truncate">{label}</span> <ExternalLink className="size-3 shrink-0" />
        </a>
      ) : (
        <span className="truncate">{label}</span>
      )}
    </span>
  );
}

/** GitHub panel on the project details page (DESIGN §10.4). Never says "deployed". */
export function GithubPanel({ project: p }: { project: AdminProjectDto }) {
  const g = p.github;
  const sync = useSyncNow();
  const status = useGithubStatus(Boolean(g));
  const configured = status.data?.configured ?? true;
  const syncing = sync.isPending;
  const c = g?.lastCommit ?? null;

  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between gap-3">
        <CardTitle>GitHub</CardTitle>
        {g && configured ? (
          <Button
            variant="ghost"
            size="sm"
            onClick={() => sync.mutate(p.id)}
            disabled={syncing}
            aria-label="Sync GitHub now"
          >
            {syncing ? <Loader2 className="animate-spin" /> : <RefreshCw />} Sync
          </Button>
        ) : null}
      </CardHeader>
      <CardContent className="grid gap-3 text-sm">
        {!g ? (
          <span className="text-muted">No repository linked.</span>
        ) : (
          <>
            <RepoLabel github={g} />
            {c ? (
              <div className="grid gap-1">
                <span>
                  Last commit <RelativeTime t={c.at} />
                </span>
                {c.message ? <p className="line-clamp-2 text-muted">“{c.message}”</p> : null}
                <span className="flex flex-wrap items-center gap-x-2 gap-y-1 font-mono text-muted text-xs">
                  <GitCommitHorizontal className="size-3.5" aria-hidden />
                  {c.url ? (
                    <a
                      href={c.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-0.5 hover:text-primary"
                      aria-label={`Commit ${c.sha.slice(0, 7)} on GitHub`}
                    >
                      {c.sha.slice(0, 7)} <ExternalLink className="size-3" />
                    </a>
                  ) : (
                    c.sha.slice(0, 7)
                  )}
                  {c.author ? <span>· {c.author}</span> : null}
                  {g.trackedBranch ? (
                    <span className="inline-flex items-center gap-1">
                      · <GitBranch className="size-3" aria-hidden /> {g.trackedBranch}
                    </span>
                  ) : null}
                </span>
              </div>
            ) : g.syncErrorKind === 'empty' ? (
              <span className="text-muted">No commits yet.</span>
            ) : null}
            <span className="text-muted text-xs">
              {!configured ? (
                "GitHub isn't configured. Set GITHUB_TOKEN to sync."
              ) : g.lastSyncSuccessAt ? (
                <>
                  Synced <RelativeTime t={g.lastSyncSuccessAt} />
                </>
              ) : g.syncStatus === 'never' ? (
                'Not synced yet.'
              ) : null}
            </span>
            <GithubSyncNotice github={g} onRetry={() => sync.mutate(p.id)} retrying={syncing} />
          </>
        )}
      </CardContent>
    </Card>
  );
}
