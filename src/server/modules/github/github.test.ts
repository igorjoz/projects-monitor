import { eq } from 'drizzle-orm';
import { afterEach, describe, expect, it } from 'vitest';
import { githubRepos } from '../../db/schema.js';
import { getKvNumber, KV } from '../../lib/kv.js';
import { adminHarness, T0 } from '../../test/harness.js';
import { mapGithubError, parseTokenExpiration } from './client.js';

const TOKEN = 'github_pat_TEST_SECRET_123';

interface Reply {
  status: number;
  body?: unknown;
  headers?: Record<string, string>;
}
type Handler = (req: { path: string; ifNoneMatch: string | null }) => Reply;

/** A minimal GitHub API stub behind Octokit's `request.fetch`. */
class FakeGithub {
  routes = new Map<string, Handler>();
  calls: { path: string; ifNoneMatch: string | null; auth: string | null }[] = [];
  commonHeaders: Record<string, string> = {
    'x-ratelimit-remaining': '4999',
    'x-ratelimit-reset': '1900000000',
  };

  on(path: string, h: Handler | Reply) {
    this.routes.set(path, typeof h === 'function' ? h : () => h);
    return this;
  }

  fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url);
    const headers = new Headers(init?.headers);
    const req = { path: url.pathname, ifNoneMatch: headers.get('if-none-match') };
    this.calls.push({ ...req, auth: headers.get('authorization') });
    const h = this.routes.get(url.pathname);
    const r: Reply = h ? h(req) : { status: 404, body: { message: 'Not Found' } };
    return new Response(r.status === 304 || r.body === undefined ? null : JSON.stringify(r.body), {
      status: r.status,
      headers: { 'content-type': 'application/json', ...this.commonHeaders, ...r.headers },
    });
  }) as typeof fetch;
}

const repoBody = (over: Record<string, unknown> = {}) => ({
  id: 42,
  name: 'globemory-web-app',
  full_name: 'igorjoz/globemory-web-app',
  description: 'Travel journal',
  html_url: 'https://github.com/igorjoz/globemory-web-app',
  private: false,
  default_branch: 'main',
  ...over,
});

const commitBody = (over: Record<string, unknown> = {}) => ({
  sha: 'a1b2c3d4e5f6a7b8c9d0',
  html_url: 'https://github.com/igorjoz/globemory-web-app/commit/a1b2c3d',
  author: { login: 'igorjoz' },
  commit: {
    message: 'Fix offline sync race\n\nLonger body that must not be stored.',
    author: { name: 'Igor', date: '2026-11-30T10:00:00Z' },
    committer: { name: 'GitHub', date: '2026-11-30T10:05:00Z' },
  },
  ...over,
});

/** A repo that answers 200 the first time and 304 when the ETag matches. */
function conditional(etag: string, body: unknown): Handler {
  return (req) => (req.ifNoneMatch === etag ? { status: 304 } : { status: 200, body, headers: { etag } });
}

function standardRepo(gh: FakeGithub) {
  return gh
    .on('/repos/igorjoz/globemory-web-app', conditional('"r1"', repoBody()))
    .on('/repos/igorjoz/globemory-web-app/commits/main', conditional('"c1"', commitBody()));
}

type H = Awaited<ReturnType<typeof adminHarness>>;
let h: H | undefined;
afterEach(async () => {
  await h?.close();
  h = undefined;
});

async function setup(gh: FakeGithub, env: Record<string, string> = { GITHUB_TOKEN: TOKEN }) {
  h = await adminHarness({ env, githubFetch: gh.fetch, githubDelayMs: 0 });
  return h;
}

async function api(method: string, url: string, payload?: unknown) {
  const res = await h!.app.inject({
    method: method as 'GET',
    url,
    headers: h!.auth.headers,
    payload: payload as object,
  });
  return { status: res.statusCode, body: res.body ? res.json() : null, raw: res.body };
}

async function createLinked(repo = 'igorjoz/globemory-web-app', extra: Record<string, unknown> = {}) {
  const r = await api('POST', '/api/admin/projects', { github: { repo }, ...extra });
  expect(r.status).toBe(201);
  await h!.ctx.github.idle();
  return r.body.id as number;
}

const row = (id: number) => h!.ctx.db.select().from(githubRepos).where(eq(githubRepos.projectId, id)).get()!;

describe('GitHub sync', () => {
  it('stores metadata and the latest commit on create, then uses ETags (304 = success)', async () => {
    const gh = standardRepo(new FakeGithub());
    await setup(gh);
    const id = await createLinked();

    const detail = (await api('GET', `/api/admin/projects/${id}`)).body;
    expect(detail.displayName).toBe('globemory-web-app');
    expect(detail.displayDescription).toBe('Travel journal');
    expect(detail.github).toMatchObject({
      name: 'globemory-web-app',
      isPrivate: false,
      defaultBranch: 'main',
      trackedBranch: 'main',
      htmlUrl: 'https://github.com/igorjoz/globemory-web-app',
      syncStatus: 'ok',
      syncErrorKind: null,
      lastSyncSuccessAt: T0,
      lastCommit: {
        sha: 'a1b2c3d4e5f6a7b8c9d0',
        at: Date.parse('2026-11-30T10:05:00Z'),
        message: 'Fix offline sync race',
        author: 'igorjoz',
        url: 'https://github.com/igorjoz/globemory-web-app/commit/a1b2c3d',
      },
    });
    expect(gh.calls.every((c) => c.auth === `token ${TOKEN}`)).toBe(true);

    h!.clock.advance(15 * 60_000);
    gh.calls = [];
    const res = await h!.ctx.github.syncAll();
    expect(res).toEqual({ synced: 1, failed: 0, skipped: false });
    expect(gh.calls.map((c) => c.ifNoneMatch)).toEqual(['"r1"', '"c1"']);
    const r = row(id);
    expect(r.syncStatus).toBe('ok');
    expect(r.lastSyncSuccessAt).toBe(T0 + 15 * 60_000);
    expect(r.lastCommitSha).toBe('a1b2c3d4e5f6a7b8c9d0');
    expect(r.name).toBe('globemory-web-app');
  });

  it('never overwrites overrides; resetting an override restores the GitHub value', async () => {
    const gh = standardRepo(new FakeGithub());
    await setup(gh);
    const id = await createLinked('igorjoz/globemory-web-app', {
      nameOverride: 'Globemory',
      descriptionOverride: 'My travel app',
    });
    await h!.ctx.github.syncAll();
    let p = (await api('GET', `/api/admin/projects/${id}`)).body;
    expect(p).toMatchObject({
      displayName: 'Globemory',
      nameOverride: 'Globemory',
      displayDescription: 'My travel app',
      github: { name: 'globemory-web-app', description: 'Travel journal' },
    });
    p = (await api('PATCH', `/api/admin/projects/${id}`, { nameOverride: null, descriptionOverride: '' }))
      .body;
    expect(p).toMatchObject({
      displayName: 'globemory-web-app',
      nameOverride: null,
      displayDescription: 'Travel journal',
      descriptionOverride: null,
    });
  });

  it('keeps the last good data on failure and leaves lastSyncSuccessAt unchanged', async () => {
    const gh = standardRepo(new FakeGithub());
    await setup(gh);
    const id = await createLinked();
    gh.on('/repos/igorjoz/globemory-web-app', { status: 502, body: { message: 'Bad gateway' } });
    h!.clock.advance(60_000);
    await h!.ctx.github.syncProject(id);
    const r = row(id);
    expect(r).toMatchObject({
      syncStatus: 'error',
      syncErrorKind: 'network',
      lastSyncAttemptAt: T0 + 60_000,
      lastSyncSuccessAt: T0,
      name: 'globemory-web-app',
      lastCommitSha: 'a1b2c3d4e5f6a7b8c9d0',
    });
  });

  it('maps 404, 409 and 422 to not_found, empty and branch_missing', async () => {
    const gh = new FakeGithub()
      .on('/repos/igorjoz/empty', {
        status: 200,
        body: repoBody({ name: 'empty', full_name: 'igorjoz/empty' }),
      })
      .on('/repos/igorjoz/empty/commits/main', { status: 409, body: { message: 'Git Repository is empty.' } })
      .on('/repos/igorjoz/branchy', {
        status: 200,
        body: repoBody({ name: 'branchy', full_name: 'igorjoz/branchy' }),
      })
      .on('/repos/igorjoz/branchy/commits/release', { status: 422, body: { message: 'No commit found' } });
    await setup(gh);
    const missing = await createLinked('igorjoz/missing');
    expect(row(missing)).toMatchObject({ syncStatus: 'error', syncErrorKind: 'not_found', isPrivate: null });

    const empty = await createLinked('igorjoz/empty');
    expect(row(empty)).toMatchObject({
      syncStatus: 'ok',
      syncErrorKind: 'empty',
      lastCommitSha: null,
      name: 'empty',
    });

    const branchy = await createLinked('igorjoz/branchy');
    const put = await api('PUT', `/api/admin/projects/${branchy}/github`, {
      repo: 'igorjoz/branchy',
      branchOverride: 'release',
    });
    expect(put.status).toBe(200);
    await h!.ctx.github.idle();
    // Metadata from the same run is still stored; the default branch is suggested in the UI.
    expect(row(branchy)).toMatchObject({
      syncStatus: 'error',
      syncErrorKind: 'branch_missing',
      defaultBranch: 'main',
      name: 'branchy',
    });
  });

  it('on 401 marks every repo as auth, stores the error time and stops the run', async () => {
    const gh = standardRepo(new FakeGithub()).on('/repos/igorjoz/second', {
      status: 200,
      body: repoBody({ name: 'second', full_name: 'igorjoz/second' }),
    });
    await setup(gh);
    const a = await createLinked();
    const b = await createLinked('igorjoz/second');
    gh.routes.clear();
    gh.on('/repos/igorjoz/globemory-web-app', { status: 401, body: { message: 'Bad credentials' } });
    gh.on('/repos/igorjoz/second', { status: 401, body: { message: 'Bad credentials' } });
    h!.clock.advance(60_000);
    gh.calls = [];
    const res = await h!.ctx.github.syncAll();
    expect(gh.calls).toHaveLength(1);
    expect(res.failed).toBe(2);
    expect(row(a).syncErrorKind).toBe('auth');
    expect(row(b).syncErrorKind).toBe('auth');
    expect(row(a).name).toBe('globemory-web-app');
    expect(getKvNumber(h!.ctx.db, KV.githubLastAuthErrorAt)).toBe(T0 + 60_000);
    const overview = (await api('GET', '/api/admin/overview')).body;
    expect(overview.github.lastAuthErrorAt).toBe(T0 + 60_000);
  });

  it('backs off on primary and secondary rate limits', async () => {
    const gh = standardRepo(new FakeGithub());
    await setup(gh);
    const id = await createLinked();
    const reset = Math.floor((T0 + 30 * 60_000) / 1000);
    gh.on('/repos/igorjoz/globemory-web-app', {
      status: 403,
      body: { message: 'API rate limit exceeded' },
      headers: { 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': String(reset) },
    });
    await h!.ctx.github.syncProject(id);
    expect(row(id).syncErrorKind).toBe('rate_limited');
    expect(getKvNumber(h!.ctx.db, KV.githubRateLimitResetAt)).toBe(reset * 1000);

    gh.calls = [];
    expect(await h!.ctx.github.syncAll()).toMatchObject({ skipped: true });
    expect(gh.calls).toHaveLength(0);

    // After the reset, a secondary limit (retry-after) backs off again.
    h!.clock.advance(31 * 60_000);
    gh.on('/repos/igorjoz/globemory-web-app', {
      status: 429,
      body: { message: 'You have exceeded a secondary rate limit' },
      headers: { 'retry-after': '120' },
    });
    await h!.ctx.github.syncAll();
    expect(getKvNumber(h!.ctx.db, KV.githubRateLimitResetAt)).toBe(h!.clock.now() + 120_000);
  });

  it('follows renames via full_name', async () => {
    const gh = new FakeGithub()
      .on('/repos/igorjoz/old-name', {
        status: 200,
        body: repoBody({ name: 'new-name', full_name: 'igorjoz/new-name' }),
      })
      .on('/repos/igorjoz/new-name/commits/main', { status: 200, body: commitBody() });
    await setup(gh);
    const id = await createLinked('igorjoz/old-name');
    expect(row(id)).toMatchObject({ owner: 'igorjoz', repo: 'new-name', syncStatus: 'ok' });
  });

  it('records token expiry from response headers and reports it in the overview', async () => {
    const gh = standardRepo(new FakeGithub());
    gh.commonHeaders['github-authentication-token-expiration'] = '2026-12-10 12:00:00 UTC';
    await setup(gh);
    await createLinked();
    const expires = Date.UTC(2026, 11, 10, 12, 0, 0);
    expect(getKvNumber(h!.ctx.db, KV.githubTokenExpiresAt)).toBe(expires);
    const overview = (await api('GET', '/api/admin/overview')).body;
    expect(overview.github).toEqual({ configured: true, tokenExpiresAt: expires, lastAuthErrorAt: null });
  });

  it('a branch change drops the commit ETag and syncs the new branch', async () => {
    const gh = standardRepo(new FakeGithub()).on(
      '/repos/igorjoz/globemory-web-app/commits/dev',
      conditional('"d1"', commitBody({ sha: 'dddddddddd' })),
    );
    await setup(gh);
    const id = await createLinked();
    gh.calls = [];
    await api('PUT', `/api/admin/projects/${id}/github`, {
      repo: 'igorjoz/globemory-web-app',
      branchOverride: 'dev',
    });
    await h!.ctx.github.idle();
    expect(gh.calls.at(-1)).toMatchObject({
      path: '/repos/igorjoz/globemory-web-app/commits/dev',
      ifNoneMatch: null,
    });
    expect(row(id)).toMatchObject({ trackedBranch: 'dev', lastCommitSha: 'dddddddddd' });
  });
});

describe('GitHub API routes', () => {
  it('POST /projects/:id/sync returns the sync state and is throttled', async () => {
    const gh = standardRepo(new FakeGithub());
    await setup(gh);
    const id = await createLinked();
    h!.clock.advance(60_000);
    const first = await api('POST', `/api/admin/projects/${id}/sync`);
    expect(first.status).toBe(200);
    expect(first.body.github).toMatchObject({ syncStatus: 'ok', lastSyncSuccessAt: T0 + 60_000 });
    const second = await api('POST', `/api/admin/projects/${id}/sync`);
    expect(second.status).toBe(429);
    h!.clock.advance(10_000);
    expect((await api('POST', `/api/admin/projects/${id}/sync`)).status).toBe(200);
  });

  it('reports "not configured" without a token and never calls GitHub', async () => {
    const gh = standardRepo(new FakeGithub());
    await setup(gh, {});
    const id = await createLinked();
    expect(gh.calls).toHaveLength(0);
    expect(row(id).syncStatus).toBe('never');
    expect((await api('POST', `/api/admin/projects/${id}/sync`)).body.error.code).toBe(
      'github_not_configured',
    );
    expect((await api('GET', '/api/admin/github/status')).body).toMatchObject({
      configured: false,
      valid: false,
    });
    expect((await api('GET', '/api/admin/github/repos')).status).toBe(409);
  });

  it('GET /github/status checks the token and exposes rate limit and expiry', async () => {
    const gh = new FakeGithub().on('/user', { status: 200, body: { login: 'igorjoz' } });
    gh.commonHeaders['github-authentication-token-expiration'] = '2027-06-01 00:00:00 +0200';
    await setup(gh);
    const s = (await api('GET', '/api/admin/github/status')).body;
    expect(s).toEqual({
      configured: true,
      valid: true,
      login: 'igorjoz',
      error: null,
      tokenExpiresAt: Date.UTC(2027, 4, 31, 22, 0, 0),
      rateLimit: { remaining: 4999, resetAt: 1_900_000_000_000 },
      lastAuthErrorAt: null,
    });
    expect(JSON.stringify(s)).not.toContain(TOKEN);
  });

  it('GET /github/status reports an invalid token', async () => {
    const gh = new FakeGithub().on('/user', { status: 401, body: { message: 'Bad credentials' } });
    await setup(gh);
    const s = (await api('GET', '/api/admin/github/status')).body;
    expect(s).toMatchObject({ configured: true, valid: false, error: 'auth', lastAuthErrorAt: T0 });
  });

  it('GET /github/repos lists repos sorted by push time, filtered by q and cached', async () => {
    const repo = (name: string, pushed: string, isPrivate = false) => ({
      name,
      owner: { login: 'igorjoz' },
      private: isPrivate,
      default_branch: 'main',
      description: `${name} description`,
      pushed_at: pushed,
    });
    const gh = new FakeGithub().on('/user/repos', {
      status: 200,
      body: [repo('older', '2026-01-01T00:00:00Z'), repo('newer', '2026-11-01T00:00:00Z', true)],
    });
    await setup(gh);
    const all = (await api('GET', '/api/admin/github/repos')).body.items;
    expect(all.map((r: { repo: string }) => r.repo)).toEqual(['newer', 'older']);
    expect(all[0]).toEqual({
      owner: 'igorjoz',
      repo: 'newer',
      isPrivate: true,
      defaultBranch: 'main',
      description: 'newer description',
      pushedAt: Date.parse('2026-11-01T00:00:00Z'),
    });
    const filtered = (await api('GET', '/api/admin/github/repos?q=OLD')).body.items;
    expect(filtered.map((r: { repo: string }) => r.repo)).toEqual(['older']);
    expect(gh.calls.filter((c) => c.path === '/user/repos')).toHaveLength(1);
  });

  it('requires a session for the GitHub routes', async () => {
    await setup(new FakeGithub());
    for (const url of ['/api/admin/github/status', '/api/admin/github/repos']) {
      expect((await h!.app.inject({ method: 'GET', url })).statusCode).toBe(401);
    }
  });
});

describe('GitHub helpers', () => {
  it('parses the token expiration header', () => {
    expect(parseTokenExpiration('2026-12-10 12:00:00 UTC')).toBe(Date.UTC(2026, 11, 10, 12));
    expect(parseTokenExpiration('2026-12-10 12:00:00 -0700')).toBe(Date.UTC(2026, 11, 10, 19));
    expect(parseTokenExpiration('garbage')).toBeNull();
    expect(parseTokenExpiration(undefined)).toBeNull();
  });

  it('maps errors without leaking request details', () => {
    const headers = { 'x-ratelimit-remaining': '10' };
    expect(mapGithubError({ status: 500 }, 'repo', 0).kind).toBe('network');
    expect(mapGithubError({ status: 401, response: { headers } }, 'repo', 0).kind).toBe('auth');
    expect(mapGithubError({ status: 403, response: { headers } }, 'repo', 0).kind).toBe('not_found');
    expect(mapGithubError({ status: 404, response: { headers } }, 'commit', 0).kind).toBe('branch_missing');
    expect(mapGithubError({ status: 418, response: { headers } }, 'repo', 0).kind).toBe('unknown');
    expect(mapGithubError({ status: 401, response: { headers } }, 'repo', 0).message).not.toContain('token');
  });
});
