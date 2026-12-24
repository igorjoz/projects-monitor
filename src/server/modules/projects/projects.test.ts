import { eq } from 'drizzle-orm';
import { afterEach, describe, expect, it } from 'vitest';
import type { AdminProjectDto } from '../../../shared/types.js';
import {
  checks,
  githubRepos,
  monitorPauses,
  monitorState,
  projects,
  projectTechnologies,
  technologies,
} from '../../db/schema.js';
import { adminHarness } from '../../test/harness.js';
import { compareBy } from './service.js';

type H = Awaited<ReturnType<typeof adminHarness>>;
let h: H | undefined;
afterEach(async () => {
  await h?.close();
  h = undefined;
});

async function api(method: string, url: string, payload?: unknown) {
  const res = await h!.app.inject({
    method: method as 'GET',
    url,
    headers: h!.auth.headers,
    payload: payload as object,
  });
  return { status: res.statusCode, body: res.body ? res.json() : null };
}

describe('projects API', () => {
  it('creates a project with only a URL, only a repo, or only a name; private by default', async () => {
    h = await adminHarness();
    const a = await api('POST', '/api/admin/projects', { appUrl: 'https://globemory.app/' });
    expect(a.status).toBe(201);
    expect(a.body).toMatchObject({
      displayName: 'globemory.app',
      publicSlug: 'globemory',
      isPublic: false,
      stage: 'development',
      monitor: { status: 'pending' },
    });
    const b = await api('POST', '/api/admin/projects', {
      github: { repo: 'https://github.com/igorjoz/globemory-web-app.git' },
    });
    expect(b.status).toBe(201);
    expect(b.body).toMatchObject({
      displayName: 'globemory-web-app',
      publicSlug: 'globemory-web-app',
      github: { owner: 'igorjoz', repo: 'globemory-web-app', syncStatus: 'never', isPrivate: null },
      monitor: { status: 'not_monitored' },
    });
    const c = await api('POST', '/api/admin/projects', { nameOverride: 'Pocket Ledger' });
    expect(c.body).toMatchObject({ displayName: 'Pocket Ledger', publicSlug: 'pocket-ledger' });
    expect(c.body.visibility).toMatchObject({ showName: true, showUptime: false, showRepoLink: false });
  });

  it('requires a name, URL or repo', async () => {
    h = await adminHarness();
    const r = await api('POST', '/api/admin/projects', { stage: 'idea' });
    expect(r.status).toBe(400);
    expect(r.body.error.code).toBe('validation_error');
  });

  it('validates URLs and repos', async () => {
    h = await adminHarness();
    expect((await api('POST', '/api/admin/projects', { appUrl: 'ftp://x.y' })).status).toBe(400);
    expect((await api('POST', '/api/admin/projects', { appUrl: 'https://u:p@x.y' })).status).toBe(400);
    expect((await api('POST', '/api/admin/projects', { github: { repo: 'not a repo' } })).status).toBe(400);
  });

  it('generates unique slugs and rejects taken custom slugs', async () => {
    h = await adminHarness();
    await api('POST', '/api/admin/projects', { nameOverride: 'Globemory' });
    const second = await api('POST', '/api/admin/projects', { nameOverride: 'Globemory' });
    expect(second.body.publicSlug).toBe('globemory-2');
    const taken = await api('PATCH', `/api/admin/projects/${second.body.id}`, { publicSlug: 'globemory' });
    expect(taken.status).toBe(409);
  });

  it('overrides can be reset to the GitHub value with null', async () => {
    h = await adminHarness();
    const p = (await api('POST', '/api/admin/projects', { github: { repo: 'igorjoz/globemory-web-app' } }))
      .body;
    const named = await api('PATCH', `/api/admin/projects/${p.id}`, { nameOverride: 'Globemory' });
    expect(named.body.displayName).toBe('Globemory');
    const reset = await api('PATCH', `/api/admin/projects/${p.id}`, { nameOverride: null });
    expect(reset.body.displayName).toBe('globemory-web-app');
    const blank = await api('PATCH', `/api/admin/projects/${p.id}`, { nameOverride: '   ' });
    expect(blank.body.nameOverride).toBeNull();
  });

  it('assigns technologies in order', async () => {
    h = await adminHarness();
    const techs = h.ctx.db.select().from(technologies).all();
    expect(techs.length).toBeGreaterThan(30);
    const react = techs.find((t) => t.slug === 'react')!;
    const ts = techs.find((t) => t.slug === 'typescript')!;
    expect(react.iconSvgPath).toMatch(/^M/);
    const p = (
      await api('POST', '/api/admin/projects', { nameOverride: 'X', technologyIds: [ts.id, react.id] })
    ).body;
    expect(p.technologies.map((t: { slug: string }) => t.slug)).toEqual(['typescript', 'react']);
    const upd = await api('PUT', `/api/admin/projects/${p.id}/technologies`, { technologyIds: [react.id] });
    expect(upd.body.technologies).toHaveLength(1);
    expect(
      (await api('PUT', `/api/admin/projects/${p.id}/technologies`, { technologyIds: [99999] })).status,
    ).toBe(400);
  });

  it('archiving pauses monitoring; unarchiving resumes it', async () => {
    h = await adminHarness();
    const p = (await api('POST', '/api/admin/projects', { appUrl: 'https://a.example' }))
      .body as AdminProjectDto;
    const archived = (await api('PATCH', `/api/admin/projects/${p.id}`, { stage: 'archived' })).body;
    expect(archived.monitor.status).toBe('paused');
    expect(archived.monitoring.enabled).toBe(false);
    expect(h.ctx.db.select().from(monitorPauses).all()).toMatchObject([
      { reason: 'archived', endedAt: null },
    ]);
    const back = (await api('PATCH', `/api/admin/projects/${p.id}`, { stage: 'production' })).body;
    expect(back.monitor.status).toBe('pending');
    expect(back.monitoring.enabled).toBe(true);
    expect(h.ctx.db.select().from(monitorPauses).all()[0]?.endedAt).not.toBeNull();
    // Archived projects are hidden from the default list.
    await api('PATCH', `/api/admin/projects/${p.id}`, { stage: 'archived' });
    expect((await api('GET', '/api/admin/projects')).body.items).toHaveLength(0);
    expect((await api('GET', '/api/admin/projects?includeArchived=true')).body.items).toHaveLength(1);
  });

  it('removing the URL makes the project not monitored; adding one starts pending', async () => {
    h = await adminHarness();
    const p = (await api('POST', '/api/admin/projects', { nameOverride: 'X' })).body;
    expect(p.monitor.status).toBe('not_monitored');
    const withUrl = (await api('PATCH', `/api/admin/projects/${p.id}`, { appUrl: 'https://x.example' })).body;
    expect(withUrl.monitor.status).toBe('pending');
    const removed = (await api('PATCH', `/api/admin/projects/${p.id}`, { appUrl: '' })).body;
    expect(removed.monitor.status).toBe('not_monitored');
    expect(h.ctx.db.select().from(monitorState).all()).toHaveLength(0);
  });

  it('delete cascades', async () => {
    h = await adminHarness();
    const p = (await api('POST', '/api/admin/projects', { appUrl: 'https://x.example', technologyIds: [1] }))
      .body;
    h.ctx.db.insert(checks).values({ projectId: p.id, checkedAt: 1, outcome: 'up' }).run();
    expect((await api('DELETE', `/api/admin/projects/${p.id}`)).status).toBe(204);
    expect(h.ctx.db.select().from(checks).all()).toHaveLength(0);
    expect(
      h.ctx.db.select().from(projectTechnologies).where(eq(projectTechnologies.projectId, p.id)).all(),
    ).toHaveLength(0);
    expect((await api('GET', `/api/admin/projects/${p.id}`)).status).toBe(404);
  });

  it('a repository can be linked to one project only', async () => {
    h = await adminHarness();
    await api('POST', '/api/admin/projects', { github: { repo: 'igorjoz/a' } });
    const p2 = (await api('POST', '/api/admin/projects', { nameOverride: 'B' })).body;
    expect((await api('PUT', `/api/admin/projects/${p2.id}/github`, { repo: 'igorjoz/a' })).status).toBe(409);
    const linked = await api('PUT', `/api/admin/projects/${p2.id}/github`, {
      repo: 'igorjoz/b',
      branchOverride: 'dev',
    });
    expect(linked.body.github).toMatchObject({ repo: 'b', branchOverride: 'dev' });
    expect((await api('DELETE', `/api/admin/projects/${p2.id}/github`)).body.github).toBeNull();
  });

  it('search and filters', async () => {
    h = await adminHarness();
    await api('POST', '/api/admin/projects', { nameOverride: 'Globemory', stage: 'production' });
    await api('POST', '/api/admin/projects', { nameOverride: 'Pocket Ledger', stage: 'beta' });
    expect((await api('GET', '/api/admin/projects?q=glob')).body.items).toHaveLength(1);
    expect((await api('GET', '/api/admin/projects?stage=beta')).body.items[0].displayName).toBe(
      'Pocket Ledger',
    );
    expect((await api('GET', '/api/admin/projects?status=not_monitored')).body.items).toHaveLength(2);
  });

  it('multi-value filters: stage, status, visibility and tech (all of)', async () => {
    h = await adminHarness();
    const names = (r: { body: { items: AdminProjectDto[] } }) =>
      r.body.items.map((p) => p.displayName).sort();
    const react = (await api('POST', '/api/admin/technologies', { name: 'Tst React', slug: 'tst-react' }))
      .body;
    const ts = (await api('POST', '/api/admin/technologies', { name: 'Tst TS', slug: 'tst-ts' })).body;
    const a = (await api('POST', '/api/admin/projects', { nameOverride: 'Alpha', stage: 'production' })).body;
    const b = (
      await api('POST', '/api/admin/projects', {
        nameOverride: 'Beta',
        stage: 'beta',
        appUrl: 'https://beta.example.com',
      })
    ).body;
    await api('POST', '/api/admin/projects', { nameOverride: 'Gamma', stage: 'idea' });
    await api('POST', '/api/admin/projects', { nameOverride: 'Old', stage: 'archived' });
    await api('PUT', `/api/admin/projects/${a.id}/technologies`, { technologyIds: [react.id, ts.id] });
    await api('PUT', `/api/admin/projects/${b.id}/technologies`, { technologyIds: [react.id] });
    await api('PUT', `/api/admin/projects/${b.id}/visibility`, { isPublic: true });

    expect(names(await api('GET', '/api/admin/projects?stage=production,beta'))).toEqual(['Alpha', 'Beta']);
    expect(names(await api('GET', '/api/admin/projects?stage=archived'))).toEqual(['Old']);
    expect(names(await api('GET', '/api/admin/projects?status=pending,down'))).toEqual(['Beta']);
    expect(names(await api('GET', '/api/admin/projects?visibility=public'))).toEqual(['Beta']);
    expect(names(await api('GET', '/api/admin/projects?visibility=private'))).toEqual(['Alpha', 'Gamma']);
    expect(names(await api('GET', '/api/admin/projects?visibility=public,private'))).toHaveLength(3);
    expect(names(await api('GET', '/api/admin/projects?tech=tst-react'))).toEqual(['Alpha', 'Beta']);
    expect(names(await api('GET', '/api/admin/projects?tech=tst-react,tst-ts'))).toEqual(['Alpha']);
    expect(names(await api('GET', '/api/admin/projects?tech=vue'))).toEqual([]);
    // Search covers the slug and the repo too.
    expect(names(await api('GET', '/api/admin/projects?q=gamma'))).toEqual(['Gamma']);
    // Empty values mean "no filter"; unknown values are rejected.
    expect(names(await api('GET', '/api/admin/projects?stage=&status='))).toHaveLength(3);
    expect((await api('GET', '/api/admin/projects?status=broken')).status).toBe(400);
    expect((await api('GET', '/api/admin/projects?sort=random')).status).toBe(400);
  });

  it('sorts by name, status, last commit, uptime 30d and created', async () => {
    h = await adminHarness();
    const order = async (sort: string) =>
      ((await api('GET', `/api/admin/projects?sort=${sort}`)).body.items as AdminProjectDto[]).map(
        (p) => p.displayName,
      );
    const mk = async (body: object) => {
      const p = (await api('POST', '/api/admin/projects', body)).body as AdminProjectDto;
      h!.clock.advance(60_000);
      return p;
    };
    const c = await mk({ nameOverride: 'charlie', appUrl: 'https://c.example.com' });
    const a = await mk({ nameOverride: 'Alpha', github: { repo: 'igorjoz/alpha' } });
    const b = await mk({
      nameOverride: 'bravo',
      appUrl: 'https://b.example.com',
      github: { repo: 'igorjoz/b' },
    });
    h.ctx.db.update(monitorState).set({ status: 'down' }).where(eq(monitorState.projectId, c.id)).run();
    h.ctx.db
      .update(monitorState)
      .set({ status: 'operational' })
      .where(eq(monitorState.projectId, b.id))
      .run();
    const at = h.clock.now();
    h.ctx.db
      .update(githubRepos)
      .set({ lastCommitSha: 'a'.repeat(40), lastCommitAt: at - 3_600_000 })
      .where(eq(githubRepos.projectId, a.id))
      .run();
    h.ctx.db
      .update(githubRepos)
      .set({ lastCommitSha: 'b'.repeat(40), lastCommitAt: at - 60_000 })
      .where(eq(githubRepos.projectId, b.id))
      .run();

    expect(await order('name')).toEqual(['Alpha', 'bravo', 'charlie']);
    expect(await order('status')).toEqual(['charlie', 'bravo', 'Alpha']);
    expect(await order('lastCommit')).toEqual(['bravo', 'Alpha', 'charlie']);
    expect(await order('created')).toEqual(['bravo', 'Alpha', 'charlie']);
    // No checks yet → no uptime anywhere → name order.
    expect(await order('uptime30d')).toEqual(['Alpha', 'bravo', 'charlie']);
    const list = (await api('GET', '/api/admin/projects')).body.items as AdminProjectDto[];
    expect(list.find((p) => p.id === a.id)!.uptime30d).toBeNull();
    expect(h.ctx.db.select().from(projects).all()).toHaveLength(3);
  });

  it('uptime 30d sorts lowest first with unknown values last', () => {
    const p = (id: number, displayName: string, uptime30d: number | null) =>
      ({ id, displayName, uptime30d }) as AdminProjectDto;
    const sorted = [p(1, 'a', null), p(2, 'b', 0.999), p(3, 'c', 0.95), p(4, 'd', 0.999)].sort(
      compareBy('uptime30d'),
    );
    expect(sorted.map((x) => x.id)).toEqual([3, 2, 4, 1]);
  });
});

describe('technologies API', () => {
  it('searches Simple Icons and creates custom technologies', async () => {
    h = await adminHarness();
    const hits = (await api('GET', '/api/admin/technologies/icon-search?q=svelte')).body.items;
    expect(hits[0]).toMatchObject({
      slug: 'svelte',
      title: 'Svelte',
      hex: expect.any(String),
      path: expect.any(String),
    });
    const created = await api('POST', '/api/admin/technologies', {
      name: 'SvelteKit',
      simpleIconSlug: 'svelte',
    });
    expect(created.status).toBe(201);
    expect(created.body).toMatchObject({ slug: 'sveltekit', isCustom: true, iconPath: hits[0].path });
    const plain = await api('POST', '/api/admin/technologies', { name: 'My DSL' });
    expect(plain.body).toMatchObject({ slug: 'my-dsl', iconPath: null });
    expect((await api('POST', '/api/admin/technologies', { name: 'my dsl' })).status).toBe(409);
    expect(
      (await api('POST', '/api/admin/technologies', { name: 'X', simpleIconSlug: 'nope-nope' })).status,
    ).toBe(400);
    const list = (await api('GET', '/api/admin/technologies')).body.items;
    expect(list.find((t: { slug: string }) => t.slug === 'my-dsl').usageCount).toBe(0);
    expect((await api('DELETE', `/api/admin/technologies/${plain.body.id}`)).status).toBe(204);
  });
});
