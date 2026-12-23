import { and, asc, eq, ne } from 'drizzle-orm';
import type { GithubErrorKind } from '../../../shared/constants.js';
import type { GithubDto, GithubRepoOptionDto, GithubStatusDto } from '../../../shared/types.js';
import type { Db } from '../../db/client.js';
import { type GithubRepoRow, githubRepos } from '../../db/schema.js';
import { AppError, notFound, tooManyRequests } from '../../lib/errors.js';
import { deleteKv, getKvNumber, KV, setKv } from '../../lib/kv.js';
import type { Clock } from '../../lib/time.js';
import type { Logger } from '../../logger.js';
import { toGithubDto } from '../projects/repo.js';
import {
  type CommitMeta,
  GithubClient,
  GithubError,
  type HeaderObservation,
  type RepoMeta,
} from './client.js';

/** Manual "Sync now" is throttled per project (ROADMAP §10.3). */
export const MANUAL_SYNC_THROTTLE_MS = 10_000;
/** The repo picker list is cached in memory. */
const REPO_LIST_TTL_MS = 5 * 60_000;
/** `GET /user` (token validity + login) is cached in memory. */
const LOGIN_TTL_MS = 5 * 60_000;

export type SyncOutcome = 'ok' | 'error' | 'skipped';

export interface GithubServiceDeps {
  db: Db;
  clock: Clock;
  log: Logger;
  token: string | undefined;
  /** Injected fetch for tests (Octokit `request.fetch`). */
  fetch?: typeof fetch;
  /** Delay between projects in the scheduled run (ROADMAP §10.3). */
  delayMs?: number;
}

const clearedCommit = {
  lastCommitSha: null,
  lastCommitAt: null,
  lastCommitMessage: null,
  lastCommitAuthor: null,
  lastCommitUrl: null,
  commitEtag: null,
};

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * GitHub sync (ROADMAP §10). A sync only ever writes to `github_repos`; overrides on
 * `projects` are never touched. On failure the last good data is kept.
 */
export class GithubService {
  readonly client: GithubClient | null;
  private readonly inFlight = new Map<number, Promise<SyncOutcome>>();
  private readonly lastManual = new Map<number, number>();
  private rate: { remaining: number | null; resetAt: number | null } = { remaining: null, resetAt: null };
  private tokenExpiresAt: number | null;
  private repoCache: { at: number; items: GithubRepoOptionDto[] } | null = null;
  private loginCache: { at: number; login: string | null; error: GithubErrorKind | null } | null = null;

  constructor(private readonly d: GithubServiceDeps) {
    this.tokenExpiresAt = getKvNumber(d.db, KV.githubTokenExpiresAt);
    this.client = d.token
      ? new GithubClient(d.token, {
          fetch: d.fetch,
          now: () => d.clock.now(),
          onHeaders: (obs) => this.observe(obs),
        })
      : null;
  }

  get configured() {
    return this.client !== null;
  }

  private observe(obs: HeaderObservation) {
    const now = this.d.clock.now();
    if (obs.rateLimitRemaining !== null) {
      this.rate = { remaining: obs.rateLimitRemaining, resetAt: obs.rateLimitResetAt };
    }
    if (obs.tokenExpiresAt !== null && obs.tokenExpiresAt !== this.tokenExpiresAt) {
      this.tokenExpiresAt = obs.tokenExpiresAt;
      setKv(this.d.db, KV.githubTokenExpiresAt, obs.tokenExpiresAt, now);
    }
  }

  /** True while GitHub asked us to back off. */
  rateLimitedUntil(): number | null {
    const reset = getKvNumber(this.d.db, KV.githubRateLimitResetAt);
    return reset !== null && reset > this.d.clock.now() ? reset : null;
  }

  private onAuthOk() {
    if (getKvNumber(this.d.db, KV.githubLastAuthErrorAt) !== null)
      deleteKv(this.d.db, KV.githubLastAuthErrorAt);
  }

  private onError(err: GithubError, now: number) {
    if (err.kind === 'auth') {
      setKv(this.d.db, KV.githubLastAuthErrorAt, now, now);
      this.loginCache = null;
    } else if (err.kind === 'rate_limited' && err.resetAt) {
      setKv(this.d.db, KV.githubRateLimitResetAt, err.resetAt, now);
    }
  }

  private row(projectId: number): GithubRepoRow | undefined {
    return this.d.db.select().from(githubRepos).where(eq(githubRepos.projectId, projectId)).get();
  }

  private recordFailure(
    projectId: number,
    kind: GithubErrorKind,
    now: number,
    extra: Partial<GithubRepoRow> = {},
  ) {
    this.d.db
      .update(githubRepos)
      .set({ ...extra, syncStatus: 'error', syncErrorKind: kind, lastSyncAttemptAt: now })
      .where(eq(githubRepos.projectId, projectId))
      .run();
  }

  /** Renames follow GitHub, unless the new name is already linked to another project. */
  private renameFields(row: GithubRepoRow, meta: RepoMeta): { owner?: string; repo?: string } {
    if (meta.owner === row.owner && meta.repo === row.repo) return {};
    const taken = this.d.db
      .select({ id: githubRepos.projectId })
      .from(githubRepos)
      .where(
        and(
          eq(githubRepos.owner, meta.owner),
          eq(githubRepos.repo, meta.repo),
          ne(githubRepos.projectId, row.projectId),
        ),
      )
      .get();
    return taken ? {} : { owner: meta.owner, repo: meta.repo };
  }

  /**
   * Syncs one project. Concurrent calls for the same project share one run.
   * Never throws: failures are recorded on the row.
   */
  syncProject(projectId: number): Promise<SyncOutcome> {
    const running = this.inFlight.get(projectId);
    if (running) return running;
    const p = this.runSync(projectId).finally(() => this.inFlight.delete(projectId));
    this.inFlight.set(projectId, p);
    return p;
  }

  private async runSync(projectId: number): Promise<SyncOutcome> {
    const client = this.client;
    const row = this.row(projectId);
    if (!client || !row) return 'skipped';
    const now = this.d.clock.now();
    if (this.rateLimitedUntil() !== null) {
      this.recordFailure(projectId, 'rate_limited', now);
      return 'error';
    }

    let repoMeta: RepoMeta | null = null;
    let repoEtag = row.repoEtag;
    try {
      let res = await client.getRepo(row.owner, row.repo, row.repoEtag);
      // A 304 is only useful if we still have the data it refers to.
      if (!res.modified && !row.defaultBranch) res = await client.getRepo(row.owner, row.repo, null);
      if (res.modified) {
        repoMeta = res.data;
        repoEtag = res.etag;
      }
    } catch (err) {
      const e = err instanceof GithubError ? err : new GithubError('unknown', null);
      this.onError(e, now);
      this.recordFailure(projectId, e.kind, now);
      this.d.log.warn({ projectId, kind: e.kind, status: e.status }, 'github sync failed');
      return 'error';
    }
    this.onAuthOk();

    const repoFields: Partial<GithubRepoRow> = repoMeta
      ? {
          ...this.renameFields(row, repoMeta),
          ghId: repoMeta.ghId,
          name: repoMeta.name,
          description: repoMeta.description,
          htmlUrl: repoMeta.htmlUrl,
          isPrivate: repoMeta.isPrivate,
          defaultBranch: repoMeta.defaultBranch,
          repoEtag,
        }
      : {};
    const owner = repoFields.owner ?? row.owner;
    const repo = repoFields.repo ?? row.repo;
    const defaultBranch = repoMeta?.defaultBranch ?? row.defaultBranch;
    const tracked = row.branchOverride ?? defaultBranch;
    if (!tracked) {
      this.recordFailure(projectId, 'unknown', now, { ...repoFields, repoEtag: null });
      return 'error';
    }
    // The commit ETag belongs to the branch it was fetched for.
    const commitEtag = tracked === row.trackedBranch ? row.commitEtag : null;

    let commit: CommitMeta | null = null;
    let newCommitEtag = commitEtag;
    try {
      const res = await client.getLatestCommit(owner, repo, tracked, commitEtag);
      if (res.modified) {
        commit = res.data;
        newCommitEtag = res.etag;
      }
    } catch (err) {
      const e = err instanceof GithubError ? err : new GithubError('unknown', null);
      this.onError(e, now);
      if (e.kind === 'empty') {
        // The repository is fine; it just has no commits yet.
        this.d.db
          .update(githubRepos)
          .set({
            ...repoFields,
            ...clearedCommit,
            trackedBranch: tracked,
            syncStatus: 'ok',
            syncErrorKind: 'empty',
            lastSyncAttemptAt: now,
            lastSyncSuccessAt: now,
          })
          .where(eq(githubRepos.projectId, projectId))
          .run();
        return 'ok';
      }
      this.recordFailure(projectId, e.kind, now, repoFields);
      this.d.log.warn({ projectId, kind: e.kind, status: e.status }, 'github commit sync failed');
      return 'error';
    }

    this.d.db
      .update(githubRepos)
      .set({
        ...repoFields,
        ...(commit
          ? {
              lastCommitSha: commit.sha,
              lastCommitAt: commit.at,
              lastCommitMessage: commit.message,
              lastCommitAuthor: commit.author,
              lastCommitUrl: commit.url,
            }
          : {}),
        commitEtag: newCommitEtag,
        trackedBranch: tracked,
        syncStatus: 'ok',
        syncErrorKind: null,
        lastSyncAttemptAt: now,
        lastSyncSuccessAt: now,
      })
      .where(eq(githubRepos.projectId, projectId))
      .run();
    return 'ok';
  }

  /** Fire-and-forget sync after create or repo change. */
  trigger(projectId: number) {
    if (!this.client) return;
    void this.syncProject(projectId).catch((err) =>
      this.d.log.error(
        { projectId, err: { message: String((err as Error)?.message) } },
        'github sync crashed',
      ),
    );
  }

  /** Resolves once every in-flight sync has finished (tests, shutdown). */
  async idle() {
    while (this.inFlight.size) await Promise.allSettled([...this.inFlight.values()]);
  }

  /** "Sync now" (ROADMAP §5.4): throttled, returns the new sync state. */
  async syncNow(projectId: number): Promise<GithubDto> {
    if (!this.row(projectId)) throw notFound();
    if (!this.client) {
      throw new AppError(409, 'github_not_configured', "GitHub isn't configured. Set GITHUB_TOKEN.");
    }
    const now = this.d.clock.now();
    const last = this.lastManual.get(projectId);
    if (!this.inFlight.has(projectId) && last !== undefined && now - last < MANUAL_SYNC_THROTTLE_MS) {
      throw tooManyRequests('Wait a few seconds before syncing again.');
    }
    this.lastManual.set(projectId, now);
    await this.syncProject(projectId);
    return toGithubDto(this.row(projectId) ?? null)!;
  }

  /**
   * Scheduled run (ROADMAP §10.3): every linked repo, sequentially, least recently attempted
   * first. Skips entirely while rate limited; an auth failure marks every repo and stops.
   */
  async syncAll(): Promise<{ synced: number; failed: number; skipped: boolean }> {
    if (!this.client || this.rateLimitedUntil() !== null) return { synced: 0, failed: 0, skipped: true };
    const ids = this.d.db
      .select({ id: githubRepos.projectId })
      .from(githubRepos)
      .orderBy(asc(githubRepos.lastSyncAttemptAt), asc(githubRepos.projectId))
      .all()
      .map((r) => r.id);
    let synced = 0;
    let failed = 0;
    for (const [i, id] of ids.entries()) {
      if (i > 0 && (this.d.delayMs ?? 250) > 0) await sleep(this.d.delayMs ?? 250);
      const outcome = await this.syncProject(id);
      if (outcome === 'ok') synced++;
      else if (outcome === 'error') failed++;
      const kind = this.row(id)?.syncErrorKind;
      if (outcome === 'error' && kind === 'auth') {
        const now = this.d.clock.now();
        for (const rest of ids.slice(i + 1)) this.recordFailure(rest, 'auth', now);
        failed += ids.length - i - 1;
        break;
      }
      if (outcome === 'error' && kind === 'rate_limited') break;
    }
    return { synced, failed, skipped: false };
  }

  async status(): Promise<GithubStatusDto> {
    if (!this.client) {
      return {
        configured: false,
        valid: false,
        login: null,
        error: null,
        tokenExpiresAt: null,
        rateLimit: { remaining: null, resetAt: null },
        lastAuthErrorAt: null,
      };
    }
    const now = this.d.clock.now();
    if (!this.loginCache || now - this.loginCache.at > LOGIN_TTL_MS) {
      try {
        const login = await this.client.getLogin();
        this.onAuthOk();
        this.loginCache = { at: now, login, error: null };
      } catch (err) {
        const e = err instanceof GithubError ? err : new GithubError('unknown', null);
        this.onError(e, now);
        this.loginCache = { at: now, login: null, error: e.kind };
      }
    }
    return {
      configured: true,
      valid: this.loginCache.error === null,
      login: this.loginCache.login,
      error: this.loginCache.error,
      tokenExpiresAt: this.tokenExpiresAt,
      rateLimit: { remaining: this.rate.remaining, resetAt: this.rate.resetAt },
      lastAuthErrorAt: getKvNumber(this.d.db, KV.githubLastAuthErrorAt),
    };
  }

  /** Repos accessible to the token, most recently pushed first (ROADMAP §10.6). */
  async listRepos(q?: string): Promise<GithubRepoOptionDto[]> {
    if (!this.client) {
      throw new AppError(409, 'github_not_configured', "GitHub isn't configured. Set GITHUB_TOKEN.");
    }
    const now = this.d.clock.now();
    if (!this.repoCache || now - this.repoCache.at > REPO_LIST_TTL_MS) {
      try {
        const items = await this.client.listRepos();
        items.sort((a, b) => (b.pushedAt ?? 0) - (a.pushedAt ?? 0));
        this.repoCache = { at: now, items };
        this.onAuthOk();
      } catch (err) {
        const e = err instanceof GithubError ? err : new GithubError('unknown', null);
        this.onError(e, now);
        throw new AppError(502, `github_${e.kind}`, githubErrorMessage(e.kind));
      }
    }
    const needle = q?.trim().toLowerCase();
    const items = needle
      ? this.repoCache.items.filter((r) =>
          `${r.owner}/${r.repo} ${r.description ?? ''}`.toLowerCase().includes(needle),
        )
      : this.repoCache.items;
    return items.slice(0, 200);
  }
}

export function githubErrorMessage(kind: GithubErrorKind): string {
  switch (kind) {
    case 'auth':
      return 'The GitHub token is invalid or expired.';
    case 'rate_limited':
      return 'GitHub rate limit reached. Try again later.';
    case 'network':
      return "GitHub couldn't be reached.";
    case 'not_found':
      return 'Repository not found or token has no access.';
    default:
      return 'GitHub request failed.';
  }
}
