import type { GithubRepoOptionDto } from '@shared/types';
import { ChevronsUpDown, Loader2, Lock, Search } from 'lucide-react';
import { useState } from 'react';
import { RelativeTime } from '@/components/relative-time';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/menu';
import { errorMessage } from '@/lib/api';
import { cn } from '@/lib/utils';
import { useGithubRepos, useGithubStatus } from './hooks';

/**
 * Repository picker (ROADMAP §10.6, DESIGN §10.5): a searchable list of repos the token can
 * access, plus an "Enter manually" mode for `owner/repo` or a pasted GitHub URL.
 */
export function RepoPicker({
  id,
  value,
  onChange,
  invalid,
}: {
  id: string;
  value: string;
  onChange(value: string, picked?: GithubRepoOptionDto): void;
  invalid?: boolean;
}) {
  const status = useGithubStatus();
  const canList = Boolean(status.data?.configured && status.data.valid);
  const [manual, setManual] = useState(false);
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const repos = useGithubRepos(canList && open);
  const showManual = manual || !canList;

  const needle = q.trim().toLowerCase();
  const items = (repos.data ?? []).filter(
    (r) => !needle || `${r.owner}/${r.repo} ${r.description ?? ''}`.toLowerCase().includes(needle),
  );

  return (
    <div className="grid gap-1.5">
      {showManual ? (
        <Input
          id={id}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder="igorjoz/my-app or https://github.com/igorjoz/my-app"
          aria-invalid={invalid || undefined}
        />
      ) : (
        <Popover open={open} onOpenChange={setOpen}>
          <PopoverTrigger asChild>
            <Button
              id={id}
              type="button"
              variant="secondary"
              className={cn('w-full justify-between font-normal', !value && 'text-muted')}
              aria-invalid={invalid || undefined}
            >
              <span className="truncate font-mono text-xs">{value || 'Choose a repository'}</span>
              <ChevronsUpDown className="text-subtle" />
            </Button>
          </PopoverTrigger>
          <PopoverContent align="start" className="w-[min(28rem,calc(100vw-2rem))] p-2">
            <div className="relative">
              <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-subtle" />
              <Input
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder="Search repositories"
                aria-label="Search repositories"
                className="h-9 pl-8"
                autoFocus
              />
            </div>
            <div className="mt-2 max-h-72 overflow-y-auto">
              {repos.isPending ? (
                <p className="flex items-center gap-2 px-2 py-3 text-muted text-sm">
                  <Loader2 className="size-4 animate-spin" /> Loading repositories…
                </p>
              ) : repos.isError ? (
                <p className="px-2 py-3 text-danger text-sm">{errorMessage(repos.error)}</p>
              ) : items.length === 0 ? (
                <p className="px-2 py-3 text-muted text-sm">No matching repositories.</p>
              ) : (
                <ul aria-label="Repositories">
                  {items.map((r) => {
                    const full = `${r.owner}/${r.repo}`;
                    return (
                      <li key={full}>
                        <button
                          type="button"
                          onClick={() => {
                            onChange(full, r);
                            setOpen(false);
                          }}
                          aria-current={full === value || undefined}
                          className={cn(
                            'flex w-full items-start gap-2 rounded-sm px-2 py-1.5 text-left hover:bg-surface-raised',
                            full === value && 'bg-primary-subtle',
                          )}
                        >
                          {r.isPrivate ? (
                            <Lock className="mt-0.5 size-3.5 shrink-0 text-muted" aria-label="Private" />
                          ) : (
                            <span className="size-3.5 shrink-0" />
                          )}
                          <span className="min-w-0 flex-1">
                            <span className="block truncate font-mono text-xs">{full}</span>
                            {r.description ? (
                              <span className="block truncate text-muted text-xs">{r.description}</span>
                            ) : null}
                          </span>
                          {r.pushedAt ? (
                            <RelativeTime t={r.pushedAt} className="shrink-0 text-subtle text-xs" />
                          ) : null}
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          </PopoverContent>
        </Popover>
      )}
      <p className="flex flex-wrap items-center gap-x-2 text-muted text-xs">
        {!canList ? (
          status.data && !status.data.configured ? (
            "owner/repo or a GitHub URL. GitHub isn't configured, so the repository is synced once GITHUB_TOKEN is set."
          ) : (
            'owner/repo or a GitHub URL'
          )
        ) : (
          <>
            {showManual ? 'owner/repo or a GitHub URL' : 'Repositories the token can access'}
            <button
              type="button"
              className="text-primary hover:underline"
              onClick={() => setManual((m) => !m)}
            >
              {showManual ? 'Choose from list' : 'Enter manually'}
            </button>
          </>
        )}
      </p>
    </div>
  );
}
