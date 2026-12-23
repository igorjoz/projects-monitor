import { Octokit } from '@octokit/rest';
import type { GithubErrorKind } from '../../../shared/constants.js';

/** Per-request deadline for GitHub API calls. */
const REQUEST_TIMEOUT_MS = 15_000;
/** Upper bound for `/user/repos` pagination (100 per page). */
const MAX_REPO_PAGES = 10;

const silentLog = { debug() {}, info() {}, warn() {}, error() {} };

type Headers = Record<string, string | number | undefined>;

export interface RepoMeta {
  ghId: number;
  owner: string;
  repo: string;
  name: string;
  description: string | null;
  htmlUrl: string;
  isPrivate: boolean;
  defaultBranch: string;
}

export interface CommitMeta {
  sha: string;
  at: number;
  message: string;
  author: string | null;
  url: string | null;
}

export interface RepoOption {
  owner: string;
  repo: string;
  isPrivate: boolean;
  defaultBranch: string;
  description: string | null;
  pushedAt: number | null;
}

/** A conditional GET result: either fresh data with its ETag, or 304 Not Modified. */
export type Conditional<T> = { modified: true; data: T; etag: string | null } | { modified: false };

/** What the server learned from the response headers of the last request. */
export interface HeaderObservation {
  rateLimitRemaining: number | null;
  rateLimitResetAt: number | null;
  tokenExpiresAt: number | null;
}

/** GitHub failure reduced to a kind (ROADMAP §10.4). Never contains the token. */
export class GithubError extends Error {
  constructor(
    public readonly kind: GithubErrorKind,
    public readonly status: number | null,
    /** Set for rate limits: when requests may resume (ms). */
    public readonly resetAt: number | null = null,
  ) {
    super(`GitHub ${kind}${status ? ` (HTTP ${status})` : ''}`);
    this.name = 'GithubError';
  }
}

export type RequestPhase = 'repo' | 'commit' | 'other';

interface OctokitLikeError {
  status?: number;
  response?: { headers?: Headers };
}

const num = (v: unknown): number | null => {
  if (v === undefined || v === null || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};

/**
 * Parses `github-authentication-token-expiration`, e.g. `2027-01-15 10:00:00 UTC`
 * or `2027-01-15 10:00:00 +0100`.
 */
export function parseTokenExpiration(raw: unknown): number | null {
  if (typeof raw !== 'string' || !raw.trim()) return null;
  const m = /^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2}:\d{2})\s*(UTC|Z|[+-]\d{2}:?\d{2})?$/i.exec(raw.trim());
  if (!m) {
    const t = Date.parse(raw);
    return Number.isFinite(t) ? t : null;
  }
  let zone = m[3] ?? 'Z';
  if (/^utc$/i.test(zone)) zone = 'Z';
  else if (/^[+-]\d{4}$/.test(zone)) zone = `${zone.slice(0, 3)}:${zone.slice(3)}`;
  const t = Date.parse(`${m[1]}T${m[2]}${zone}`);
  return Number.isFinite(t) ? t : null;
}

export function observeHeaders(headers: Headers | undefined): HeaderObservation {
  const h = headers ?? {};
  const reset = num(h['x-ratelimit-reset']);
  return {
    rateLimitRemaining: num(h['x-ratelimit-remaining']),
    rateLimitResetAt: reset === null ? null : reset * 1000,
    tokenExpiresAt: parseTokenExpiration(h['github-authentication-token-expiration']),
  };
}

/** Maps an Octokit error to a GitHub error kind (ROADMAP §10.4). */
export function mapGithubError(err: unknown, phase: RequestPhase, now: number): GithubError {
  if (err instanceof GithubError) return err;
  const e = err as OctokitLikeError;
  const status = typeof e?.status === 'number' ? e.status : null;
  const headers = e?.response?.headers;
  // No response at all: DNS, TCP, TLS or timeout. Octokit reports these as status 500.
  if (!headers) return new GithubError('network', null);
  if (status === 401) return new GithubError('auth', status);
  if (status === 403 || status === 429) {
    const obs = observeHeaders(headers);
    if (obs.rateLimitRemaining === 0) {
      return new GithubError('rate_limited', status, obs.rateLimitResetAt ?? now + 60_000);
    }
    const retryAfter = num(headers['retry-after']);
    if (retryAfter !== null) return new GithubError('rate_limited', status, now + retryAfter * 1000);
    if (status === 429) return new GithubError('rate_limited', status, now + 60_000);
    // A 403 without rate-limit headers: the token can't access this resource.
    return new GithubError(phase === 'commit' ? 'branch_missing' : 'not_found', status);
  }
  if (phase === 'commit') {
    if (status === 409) return new GithubError('empty', status);
    if (status === 404 || status === 422) return new GithubError('branch_missing', status);
  }
  if (status === 404) return new GithubError('not_found', status);
  if (status !== null && status >= 500) return new GithubError('network', status);
  return new GithubError('unknown', status);
}

const firstLine = (s: string) => (s.split(/\r?\n/, 1)[0] ?? '').trim().slice(0, 300);

/**
 * Thin wrapper around Octokit (ROADMAP §10.2). Every call:
 * - sends `If-None-Match` when an ETag is known and turns 304 into `{ modified: false }`,
 * - reports response headers to `onHeaders` (rate limit, token expiry),
 * - throws only `GithubError`.
 * Octokit's own logging is silenced so nothing request-related leaks into logs.
 */
export class GithubClient {
  private readonly octokit: Octokit;

  constructor(
    token: string,
    private readonly opts: {
      fetch?: typeof fetch;
      now: () => number;
      onHeaders?: (obs: HeaderObservation) => void;
    },
  ) {
    this.octokit = new Octokit({
      auth: token,
      userAgent: 'projects-monitor',
      log: silentLog,
      request: opts.fetch ? { fetch: opts.fetch } : {},
    });
  }

  private async call<T>(
    phase: RequestPhase,
    fn: (request: { signal: AbortSignal }) => Promise<{ headers: Headers; data: T }>,
  ): Promise<{ headers: Headers; data: T } | null> {
    try {
      const res = await fn({ signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) });
      this.opts.onHeaders?.(observeHeaders(res.headers));
      return res;
    } catch (err) {
      const e = err as OctokitLikeError;
      if (e?.response?.headers) this.opts.onHeaders?.(observeHeaders(e.response.headers));
      if (e?.status === 304) return null;
      throw mapGithubError(err, phase, this.opts.now());
    }
  }

  private static etagHeaders(etag: string | null | undefined) {
    return etag ? { 'if-none-match': etag } : {};
  }

  async getRepo(owner: string, repo: string, etag: string | null): Promise<Conditional<RepoMeta>> {
    const res = await this.call('repo', (request) =>
      this.octokit.rest.repos.get({ owner, repo, headers: GithubClient.etagHeaders(etag), request }),
    );
    if (!res) return { modified: false };
    const d = res.data;
    const [fullOwner, fullRepo] = d.full_name.split('/');
    return {
      modified: true,
      etag: typeof res.headers.etag === 'string' ? res.headers.etag : null,
      data: {
        ghId: d.id,
        owner: fullOwner ?? owner,
        repo: fullRepo ?? repo,
        name: d.name,
        description: d.description ?? null,
        htmlUrl: d.html_url,
        isPrivate: d.private,
        defaultBranch: d.default_branch,
      },
    };
  }

  async getLatestCommit(
    owner: string,
    repo: string,
    ref: string,
    etag: string | null,
  ): Promise<Conditional<CommitMeta>> {
    const res = await this.call('commit', (request) =>
      this.octokit.rest.repos.getCommit({
        owner,
        repo,
        ref,
        headers: GithubClient.etagHeaders(etag),
        request,
      }),
    );
    if (!res) return { modified: false };
    const d = res.data;
    const date = d.commit.committer?.date ?? d.commit.author?.date ?? null;
    const at = date ? Date.parse(date) : Number.NaN;
    return {
      modified: true,
      etag: typeof res.headers.etag === 'string' ? res.headers.etag : null,
      data: {
        sha: d.sha,
        at: Number.isFinite(at) ? at : this.opts.now(),
        message: firstLine(d.commit.message ?? ''),
        author: d.author?.login ?? d.commit.author?.name ?? null,
        url: d.html_url ?? null,
      },
    };
  }

  async getLogin(): Promise<string> {
    const res = await this.call('other', (request) => this.octokit.rest.users.getAuthenticated({ request }));
    return res!.data.login;
  }

  async listRepos(): Promise<RepoOption[]> {
    const out: RepoOption[] = [];
    for (let page = 1; page <= MAX_REPO_PAGES; page++) {
      const res = await this.call('other', (request) =>
        this.octokit.rest.repos.listForAuthenticatedUser({ per_page: 100, page, sort: 'pushed', request }),
      );
      const items = res?.data ?? [];
      for (const r of items) {
        const pushed = r.pushed_at ? Date.parse(r.pushed_at) : Number.NaN;
        out.push({
          owner: r.owner.login,
          repo: r.name,
          isPrivate: r.private,
          defaultBranch: r.default_branch,
          description: r.description ?? null,
          pushedAt: Number.isFinite(pushed) ? pushed : null,
        });
      }
      if (items.length < 100) break;
    }
    return out;
  }
}
