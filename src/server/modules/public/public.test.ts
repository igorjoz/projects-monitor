import { eq } from 'drizzle-orm';
import Fastify from 'fastify';
import { afterEach, describe, expect, it } from 'vitest';
import { VISIBILITY_FIELDS, type VisibilityField } from '../../../shared/constants.js';
import {
  publicProjectCard,
  publicProjectDetail,
  publicProjectList,
  publicResponseSeries,
  publicStats,
  publicTechnologyList,
  publicUptime,
  responseSchema,
} from '../../../shared/schemas/public.js';
import type { AdminProjectDto, PublicPreviewDto } from '../../../shared/types.js';
import { githubRepos, monitorState, projects } from '../../db/schema.js';
import { adminHarness } from '../../test/harness.js';

type H = Awaited<ReturnType<typeof adminHarness>>;
let h: H | null = null;
afterEach(async () => {
  await h?.close();
  h = null;
});

const ALL_ON = Object.fromEntries(VISIBILITY_FIELDS.map((f) => [f, true])) as Record<
  VisibilityField,
  boolean
>;

async function setup() {
  h = await adminHarness();
  const H = h;
  const admin = (method: 'GET' | 'POST' | 'PUT' | 'PATCH', url: string, payload?: unknown) =>
    H.app.inject({
      method,
      url,
      headers: H.auth.headers,
      ...(payload !== undefined ? { payload } : {}),
    } as never);
  const anon = (url: string, cookie?: string) =>
    H.app.inject({ method: 'GET', url, headers: cookie ? { cookie } : {} });

  let techIds: number[] | null = null;
  async function techs() {
    if (techIds) return techIds;
    const list = (await admin('GET', '/api/admin/technologies')).json().items as {
      id: number;
      slug: string;
    }[];
    techIds = list.filter((t) => ['react', 'typescript'].includes(t.slug)).map((t) => t.id);
    if (techIds.length < 2) {
      for (const name of ['Reactish', 'Typed']) {
        techIds.push((await admin('POST', '/api/admin/technologies', { name })).json().id);
      }
    }
    return techIds;
  }

  /** A project with every kind of data: URL, monitor state, repo with a commit, stack. */
  async function project(o: {
    name: string;
    slug: string;
    status?: 'operational' | 'degraded' | 'down' | 'pending';
    repo?: { isPrivate: boolean | null };
    stage?: string;
    isPublic?: boolean;
    flags?: Partial<Record<VisibilityField, boolean>>;
    commitAt?: number;
  }) {
    const res = await admin('POST', '/api/admin/projects', {
      nameOverride: o.name,
      descriptionOverride: `${o.slug} secret description`,
      appUrl: `https://${o.slug}.example.com/`,
      publicSlug: o.slug,
      stage: o.stage ?? 'production',
      technologyIds: await techs(),
      ...(o.repo ? { github: { repo: `igorjoz/${o.slug}-repo` } } : {}),
    });
    expect(res.statusCode, res.body).toBe(201);
    const p = res.json() as AdminProjectDto;
    H.ctx.db
      .update(monitorState)
      .set({ status: o.status ?? 'operational', lastResponseMs: 321, lastHttpStatus: 503 })
      .where(eq(monitorState.projectId, p.id))
      .run();
    if (o.repo) {
      H.ctx.db
        .update(githubRepos)
        .set({
          name: `${o.slug}-repo`,
          description: 'repo description',
          isPrivate: o.repo.isPrivate,
          htmlUrl: `https://github.com/igorjoz/${o.slug}-repo`,
          lastCommitSha: 'deadbeefcafe1234',
          lastCommitAt: o.commitAt ?? H.clock.now() - 3_600_000,
          lastCommitMessage: `${o.slug} commit message`,
          lastCommitAuthor: 'commit-author-login',
          lastCommitUrl: 'https://github.com/igorjoz/x/commit/deadbeef',
          syncStatus: 'ok',
        })
        .where(eq(githubRepos.projectId, p.id))
        .run();
    }
    if (o.isPublic !== false) {
      const flags = {
        ...ALL_ON,
        ...(o.repo?.isPrivate === false ? {} : { showRepoLink: false }),
        ...o.flags,
      };
      const v = await admin('PUT', `/api/admin/projects/${p.id}/visibility`, { isPublic: true, ...flags });
      expect(v.statusCode, v.body).toBe(200);
    }
    return p;
  }

  /** Every public response for a slug plus the list endpoints, as one string (for leak scans). */
  async function allPublicBodies(slugs: string[], cookie?: string) {
    const urls = ['/api/public/projects', '/api/public/stats', '/api/public/technologies'];
    for (const s of slugs) {
      urls.push(
        `/api/public/projects/${s}`,
        `/api/public/projects/${s}/uptime?range=30d`,
        `/api/public/projects/${s}/response-times?range=24h`,
      );
    }
    const out: string[] = [];
    for (const u of urls) out.push((await anon(u, cookie)).body);
    return out.join('\n');
  }

  return { h: H, admin, anon, project, allPublicBodies };
}

describe('public API: empty and private-only', () => {
  it('with no public projects: empty lists, zero stats, and no private data anywhere', async () => {
    const t = await setup();
    await t.project({
      name: 'Hidden Alpha',
      slug: 'hidden-alpha',
      status: 'down',
      isPublic: false,
      repo: { isPrivate: true },
    });
    await t.project({ name: 'Hidden Beta', slug: 'hidden-beta', isPublic: false });

    const list = await t.anon('/api/public/projects');
    expect(list.statusCode).toBe(200);
    expect(list.json()).toEqual({ items: [] });
    expect(list.headers['cache-control']).toBe('public, max-age=30');
    expect((await t.anon('/api/public/stats')).json()).toEqual({
      projectCount: 0,
      byStage: {},
      technologyCount: 0,
    });
    expect((await t.anon('/api/public/technologies')).json()).toEqual({ items: [] });

    const bodies = await t.allPublicBodies(['hidden-alpha', 'hidden-beta']);
    for (const secret of ['Hidden', 'hidden-alpha', 'example.com', 'secret', 'commit', 'igorjoz', 'react']) {
      expect(bodies.toLowerCase()).not.toContain(secret.toLowerCase());
    }
  });
});

describe('public API: leakage matrix', () => {
  // Card keys controlled by each flag (the detail adds `uptime` / `responseStats24h`).
  const KEYS: Record<VisibilityField, { card: string[]; detail?: string[]; value?: string }> = {
    showLogo: { card: ['logo'] },
    showName: { card: ['name'], value: 'Matrix Project' },
    showDescription: { card: ['description'], value: 'secret description' },
    showAppUrl: { card: ['appUrl'], value: 'matrix.example.com' },
    showStack: { card: ['technologies'] },
    showStage: { card: ['stage'] },
    showStatus: { card: ['status'] },
    showUptime: { card: ['uptime30d', 'uptimeDays'], detail: ['uptime'] },
    showResponseTime: { card: ['lastResponseMs'], detail: ['responseStats24h'] },
    showLastCommitTime: { card: ['lastCommitAt'] },
    showLastCommitMessage: { card: ['lastCommitMessage'], value: 'commit message' },
    showRepoLink: { card: ['repoUrl'], value: 'github.com' },
  };

  it('with every flag on, all fields are present and only allowed keys appear', async () => {
    const t = await setup();
    await t.project({ name: 'Matrix Project', slug: 'matrix', repo: { isPrivate: false } });
    const list = publicProjectList.parse((await t.anon('/api/public/projects')).json());
    const card = list.items[0]!;
    for (const k of Object.values(KEYS).flatMap((x) => x.card)) expect(card, k).toHaveProperty(k);
    expect(card.logo).toEqual({ initials: 'MP' });
    expect(card.status).toBe('operational');
    expect(card.uptimeDays).toHaveLength(30);
    const detail = publicProjectDetail.parse((await t.anon('/api/public/projects/matrix')).json());
    expect(detail).toHaveProperty('uptime');
    expect(detail).toHaveProperty('responseStats24h');
    publicUptime.parse((await t.anon('/api/public/projects/matrix/uptime?range=7d')).json());
    publicResponseSeries.parse((await t.anon('/api/public/projects/matrix/response-times?range=7d')).json());
    publicStats.parse((await t.anon('/api/public/stats')).json());
    publicTechnologyList.parse((await t.anon('/api/public/technologies')).json());
    // Never public, whatever the flags: SHA, commit URL, author, HTTP codes, ids, thresholds.
    const bodies = await t.allPublicBodies(['matrix']);
    for (const never of [
      'deadbeef',
      'commit-author-login',
      '/commit/',
      '503',
      '"id"',
      'threshold',
      'errorKind',
    ])
      expect(bodies).not.toContain(never);
  });

  it.each(VISIBILITY_FIELDS)('%s off hides its field in every public response', async (flag) => {
    const t = await setup();
    await t.project({
      name: 'Matrix Project',
      slug: 'matrix',
      repo: { isPrivate: false },
      flags: { [flag]: false },
    });
    const { card: cardKeys, detail: detailKeys = [], value } = KEYS[flag];
    const card = publicProjectCard.parse((await t.anon('/api/public/projects')).json().items[0]);
    const detail = publicProjectDetail.parse((await t.anon('/api/public/projects/matrix')).json());
    for (const k of cardKeys) {
      expect(card, k).not.toHaveProperty(k);
      expect(detail, k).not.toHaveProperty(k);
    }
    for (const k of detailKeys) expect(detail, k).not.toHaveProperty(k);
    if (value) expect((await t.allPublicBodies(['matrix'])).toLowerCase()).not.toContain(value.toLowerCase());
    if (flag === 'showUptime') {
      expect((await t.anon('/api/public/projects/matrix/uptime')).statusCode).toBe(404);
    }
    if (flag === 'showResponseTime') {
      expect((await t.anon('/api/public/projects/matrix/response-times')).statusCode).toBe(404);
    }
    if (flag === 'showName') {
      // Initials would leak the name: the logo is omitted when there is no image.
      expect(card).not.toHaveProperty('logo');
    }
    if (flag === 'showStack')
      expect((await t.anon('/api/public/technologies')).json()).toEqual({ items: [] });
  });

  it('a project without a URL exposes no monitoring fields, and its history routes are 404', async () => {
    const t = await setup();
    const res = await t.admin('POST', '/api/admin/projects', {
      nameOverride: 'Repo Only',
      publicSlug: 'repo-only',
    });
    const p = res.json() as AdminProjectDto;
    await t.admin('PUT', `/api/admin/projects/${p.id}/visibility`, {
      isPublic: true,
      ...ALL_ON,
      showRepoLink: false,
    });
    const card = (await t.anon('/api/public/projects/repo-only')).json();
    expect(card.status).toBe('not_monitored');
    for (const k of ['uptime30d', 'uptimeDays', 'lastResponseMs', 'uptime', 'responseStats24h', 'appUrl'])
      expect(card).not.toHaveProperty(k);
    expect((await t.anon('/api/public/projects/repo-only/uptime')).statusCode).toBe(404);
    expect((await t.anon('/api/public/projects/repo-only/response-times')).statusCode).toBe(404);
  });
});

describe('private-repository rules', () => {
  it('the repo link cannot be enabled for a private or unsynced repo; commit time is allowed', async () => {
    const t = await setup();
    const priv = await t.project({ name: 'Private Repo', slug: 'private-repo', repo: { isPrivate: true } });
    const unknown = await t.project({
      name: 'Unknown Repo',
      slug: 'unknown-repo',
      repo: { isPrivate: null },
    });
    for (const p of [priv, unknown]) {
      const res = await t.admin('PUT', `/api/admin/projects/${p.id}/visibility`, { showRepoLink: true });
      expect(res.statusCode).toBe(400);
      expect(res.json().error.fields).toEqual({ showRepoLink: 'Repository is private.' });
    }
    const card = (await t.anon('/api/public/projects/private-repo')).json();
    expect(card).not.toHaveProperty('repoUrl');
    expect(card).toHaveProperty('lastCommitAt');
    // The message is shown only behind its own flag, and the editor warns about it.
    expect(card.lastCommitMessage).toBe('private-repo commit message');
    const preview = (
      await t.admin('GET', `/api/admin/projects/${priv.id}/public-preview`)
    ).json() as PublicPreviewDto;
    expect(preview.warnings).toContain(
      'Commit messages from private repositories may reveal internal details.',
    );
    await t.admin('PUT', `/api/admin/projects/${priv.id}/visibility`, { showLastCommitMessage: false });
    expect((await t.anon('/api/public/projects/private-repo')).json()).not.toHaveProperty(
      'lastCommitMessage',
    );
  });

  it('a repo that turns private stops being linked, with no flag migration', async () => {
    const t = await setup();
    const p = await t.project({ name: 'Turns Private', slug: 'turns', repo: { isPrivate: false } });
    expect((await t.anon('/api/public/projects/turns')).json().repoUrl).toBe(
      'https://github.com/igorjoz/turns-repo',
    );
    t.h.ctx.db.update(githubRepos).set({ isPrivate: true }).where(eq(githubRepos.projectId, p.id)).run();
    expect((await t.anon('/api/public/projects/turns')).json()).not.toHaveProperty('repoUrl');
  });

  it('warns when a private repo name or description would be the public fallback', async () => {
    const t = await setup();
    const p = await t.project({ name: 'Named', slug: 'named', repo: { isPrivate: true } });
    await t.admin('PATCH', `/api/admin/projects/${p.id}`, { nameOverride: null, descriptionOverride: null });
    const preview = (
      await t.admin('GET', `/api/admin/projects/${p.id}/public-preview`)
    ).json() as PublicPreviewDto;
    expect(preview.card?.name).toBe('named-repo');
    expect(preview.warnings).toEqual(
      expect.arrayContaining([
        'The repository name will be shown publicly.',
        'The repository description will be shown publicly.',
      ]),
    );
  });
});

describe('uniform 404', () => {
  it('unknown and private slugs return an identical 404 on every public route, with or without a session', async () => {
    const t = await setup();
    await t.project({ name: 'Private One', slug: 'private-one', isPublic: false });
    const routes = (s: string) => [
      `/api/public/projects/${s}`,
      `/api/public/projects/${s}/uptime?range=24h`,
      `/api/public/projects/${s}/response-times?range=24h`,
    ];
    const expected = { error: { code: 'not_found', message: 'Not found.' } };
    for (const cookie of [undefined, t.h.auth.cookie]) {
      for (const slug of ['private-one', 'does-not-exist', 'UPPER', '..%2F..']) {
        for (const url of routes(slug)) {
          const res = await t.anon(url, cookie);
          expect(res.statusCode, url).toBe(404);
          expect(res.json(), url).toEqual(expected);
          expect(res.headers['cache-control'], url).toBe('no-store');
        }
      }
    }
  });

  it('public responses do not vary on the session', async () => {
    const t = await setup();
    await t.project({ name: 'Visible', slug: 'visible', flags: { showUptime: false } });
    await t.project({ name: 'Private Two', slug: 'private-two', isPublic: false });
    expect(await t.allPublicBodies(['visible', 'private-two'], t.h.auth.cookie)).toBe(
      await t.allPublicBodies(['visible', 'private-two']),
    );
  });
});

describe('public stats', () => {
  it('are unaffected by private projects in any state', async () => {
    const t = await setup();
    await t.project({ name: 'Pub A', slug: 'pub-a', status: 'operational', repo: { isPrivate: false } });
    await t.project({
      name: 'Pub B',
      slug: 'pub-b',
      status: 'degraded',
      stage: 'beta',
      flags: { showStage: false },
    });
    const before = (await t.anon('/api/public/stats')).json();
    expect(before).toEqual({
      projectCount: 2,
      byStage: { production: 1 },
      technologyCount: 2,
      statusCounts: { operational: 1, degraded: 1, down: 0 },
      lastCommitAt: expect.any(Number),
    });
    for (const [i, status] of (['down', 'down', 'degraded', 'pending'] as const).entries()) {
      await t.project({
        name: `Priv ${i}`,
        slug: `priv-${i}`,
        status,
        stage: 'idea',
        isPublic: false,
        repo: { isPrivate: true },
        commitAt: t.h.clock.now(),
      });
    }
    expect((await t.anon('/api/public/stats')).json()).toEqual(before);
  });

  it('count only the fields each public project exposes', async () => {
    const t = await setup();
    await t.project({
      name: 'Quiet',
      slug: 'quiet',
      status: 'down',
      repo: { isPrivate: false },
      flags: { showStatus: false, showStack: false, showLastCommitTime: false, showStage: false },
    });
    expect((await t.anon('/api/public/stats')).json()).toEqual({
      projectCount: 1,
      byStage: {},
      technologyCount: 0,
    });
  });
});

describe('public preview', () => {
  it('GET returns exactly what visitors get; private returns null with a warning', async () => {
    const t = await setup();
    const p = await t.project({ name: 'Preview Me', slug: 'preview-me', repo: { isPrivate: false } });
    const preview = (
      await t.admin('GET', `/api/admin/projects/${p.id}/public-preview`)
    ).json() as PublicPreviewDto;
    expect(preview.card).toEqual((await t.anon('/api/public/projects')).json().items[0]);
    expect(preview.detail).toEqual((await t.anon('/api/public/projects/preview-me')).json());

    await t.admin('PUT', `/api/admin/projects/${p.id}/visibility`, { isPublic: false });
    const priv = (
      await t.admin('GET', `/api/admin/projects/${p.id}/public-preview`)
    ).json() as PublicPreviewDto;
    expect(priv).toEqual({ card: null, detail: null, warnings: ['This project is private.'] });
  });

  it('POST previews unsaved flags and overrides without persisting anything', async () => {
    const t = await setup();
    const p = await t.project({ name: 'Draft', slug: 'draft', isPublic: false });
    const res = await t.admin('POST', `/api/admin/projects/${p.id}/public-preview`, {
      isPublic: true,
      showStatus: false,
      nameOverride: 'Draft Renamed',
    });
    expect(res.statusCode, res.body).toBe(200);
    const preview = res.json() as PublicPreviewDto;
    expect(preview.card?.name).toBe('Draft Renamed');
    expect(preview.card).not.toHaveProperty('status');
    expect(preview.card?.logo).toEqual({ initials: 'DR' });
    const stored = t.h.ctx.db.select().from(projects).where(eq(projects.id, p.id)).get()!;
    expect([stored.isPublic, stored.showStatus, stored.nameOverride]).toEqual([false, true, 'Draft']);
    expect((await t.anon('/api/public/projects/draft')).statusCode).toBe(404);
    expect(
      (await t.admin('POST', `/api/admin/projects/${p.id}/public-preview`, { showSecret: true })).statusCode,
    ).toBe(400);
  });

  it('visibility changes need a session and CSRF', async () => {
    const t = await setup();
    const p = await t.project({ name: 'Guarded', slug: 'guarded', isPublic: false });
    const anon = await t.h.app.inject({
      method: 'PUT',
      url: `/api/admin/projects/${p.id}/visibility`,
      payload: { isPublic: true },
    });
    expect(anon.statusCode).toBe(401);
  });
});

describe('response schemas (second layer)', () => {
  it('drop keys the schema does not declare, even if the builder returned them', async () => {
    const app = Fastify();
    app.get('/x', { schema: { response: { 200: responseSchema(publicProjectCard) } } }, async () => ({
      slug: 'x',
      name: 'X',
      nameOverride: 'leak',
      logo: { url: '/api/logos/a', fileId: 'leak' },
      technologies: [{ slug: 'react', name: 'React', id: 7 }],
    }));
    const res = await app.inject({ method: 'GET', url: '/x' });
    expect(res.json()).toEqual({
      slug: 'x',
      name: 'X',
      logo: { url: '/api/logos/a' },
      technologies: [{ slug: 'react', name: 'React' }],
    });
    await app.close();
  });
});
