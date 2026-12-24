import { and, eq, inArray, ne } from 'drizzle-orm';
import {
  type AdminProjectSort,
  MONITOR_STATUS_SEVERITY,
  VISIBILITY_FIELDS,
} from '../../../shared/constants.js';
import type { ProjectListQuery } from '../../../shared/schemas/project.js';
import {
  projectCreateBody,
  projectGithubBody,
  projectPatchBody,
  projectTechnologiesBody,
  publicPreviewBody,
  visibilityBody,
} from '../../../shared/schemas/project.js';
import type { AdminProjectDto, PublicPreviewDto } from '../../../shared/types.js';
import { hostnameOf, slugify } from '../../../shared/url.js';
import type { AppContext } from '../../context.js';
import type { Db } from '../../db/client.js';
import { githubRepos, projects, projectTechnologies, technologies } from '../../db/schema.js';
import { AppError, badRequest, conflict, notFound } from '../../lib/errors.js';
import { parse } from '../../lib/http.js';
import { uptime7d, uptimeForRange } from '../monitoring/stats-repo.js';
import {
  publicWarnings,
  repoIsPublic,
  statsInput,
  toPublicProjectCard,
  toPublicProjectDetail,
} from './public-dto.js';
import { loadAggregate, loadAggregates, type ProjectAggregate, toAdminProjectDto } from './repo.js';

type Tx = Parameters<Parameters<Db['transaction']>[0]>[0];

function uniqueSlug(tx: Tx, base: string, exceptId?: number): string {
  const root = slugify(base) || 'project';
  for (let i = 1; i < 1000; i++) {
    const candidate = i === 1 ? root : `${root.slice(0, 55)}-${i}`;
    const taken = tx
      .select({ id: projects.id })
      .from(projects)
      .where(
        exceptId
          ? and(eq(projects.publicSlug, candidate), ne(projects.id, exceptId))
          : eq(projects.publicSlug, candidate),
      )
      .get();
    if (!taken) return candidate;
  }
  throw conflict('Could not generate a unique slug.');
}

function assertSlugFree(tx: Tx, slug: string, exceptId?: number) {
  const taken = tx
    .select({ id: projects.id })
    .from(projects)
    .where(
      exceptId
        ? and(eq(projects.publicSlug, slug), ne(projects.id, exceptId))
        : eq(projects.publicSlug, slug),
    )
    .get();
  if (taken)
    throw conflict('This slug is already used by another project.', { publicSlug: 'Slug is taken.' });
}

function assertRepoFree(tx: Tx, owner: string, repo: string, exceptProjectId?: number) {
  const taken = tx
    .select({ projectId: githubRepos.projectId })
    .from(githubRepos)
    .where(and(eq(githubRepos.owner, owner), eq(githubRepos.repo, repo)))
    .get();
  if (taken && taken.projectId !== exceptProjectId) {
    throw conflict('This repository is already linked to another project.', {
      'github.repo': 'Repository already linked.',
    });
  }
}

function writeTechnologies(tx: Tx, projectId: number, ids: number[]) {
  const unique = [...new Set(ids)];
  if (unique.length) {
    const found = tx
      .select({ id: technologies.id })
      .from(technologies)
      .where(inArray(technologies.id, unique))
      .all();
    if (found.length !== unique.length)
      throw badRequest('Unknown technology.', { technologyIds: 'Unknown technology.' });
  }
  tx.delete(projectTechnologies).where(eq(projectTechnologies.projectId, projectId)).run();
  unique.forEach((technologyId, position) => {
    tx.insert(projectTechnologies).values({ projectId, technologyId, position }).run();
  });
}

function emptyGithubFields() {
  return {
    ghId: null,
    name: null,
    description: null,
    htmlUrl: null,
    isPrivate: null,
    defaultBranch: null,
    trackedBranch: null,
    lastCommitSha: null,
    lastCommitAt: null,
    lastCommitMessage: null,
    lastCommitAuthor: null,
    lastCommitUrl: null,
    repoEtag: null,
    commitEtag: null,
    syncStatus: 'never' as const,
    syncErrorKind: null,
    lastSyncAttemptAt: null,
    lastSyncSuccessAt: null,
  };
}

const byName = (a: AdminProjectDto, b: AdminProjectDto) =>
  a.displayName.localeCompare(b.displayName, 'en', { sensitivity: 'base' }) || a.id - b.id;

/** Nulls always sort last; ties fall back to the name. */
const nullsLast = (x: number | null, y: number | null) =>
  x === null ? (y === null ? 0 : 1) : y === null ? -1 : x - y;

/**
 * Sort orders (DESIGN §10.3): name A→Z, status worst first, last commit newest first,
 * uptime 30d lowest first (the projects needing attention), created newest first.
 */
export function compareBy(sort: AdminProjectSort): (a: AdminProjectDto, b: AdminProjectDto) => number {
  switch (sort) {
    case 'name':
      return byName;
    case 'status':
      return (a, b) =>
        MONITOR_STATUS_SEVERITY[a.monitor.status] - MONITOR_STATUS_SEVERITY[b.monitor.status] || byName(a, b);
    case 'lastCommit':
      return (a, b) =>
        nullsLast(
          a.github?.lastCommit ? -a.github.lastCommit.at : null,
          b.github?.lastCommit ? -b.github.lastCommit.at : null,
        ) || byName(a, b);
    case 'uptime30d':
      return (a, b) => nullsLast(a.uptime30d, b.uptime30d) || byName(a, b);
    case 'created':
      return (a, b) => b.createdAt - a.createdAt || b.id - a.id;
  }
}

export class ProjectsService {
  constructor(private readonly ctx: AppContext) {}

  private get db() {
    return this.ctx.db;
  }

  getDto(id: number): AdminProjectDto {
    const a = loadAggregate(this.db, id);
    if (!a) throw notFound();
    return this.toDto(a, this.ctx.clock.now());
  }

  private toDto(a: ProjectAggregate, now: number): AdminProjectDto {
    if (!a.state) return toAdminProjectDto(a);
    return toAdminProjectDto(a, {
      uptime7d: uptime7d(this.db, a.project, now),
      uptime30d: uptimeForRange(this.db, a.project, '30d', now).percent,
    });
  }

  /**
   * The admin list (ROADMAP §5.4). Archived projects are hidden unless asked for or filtered by stage.
   * Multi-value filters match any of their values; `tech` requires every listed technology.
   */
  list(filter: Partial<ProjectListQuery>): AdminProjectDto[] {
    const now = this.ctx.clock.now();
    const q = filter.q?.trim().toLowerCase();
    const stages = filter.stage?.length ? new Set(filter.stage) : null;
    const statuses = filter.status?.length ? new Set(filter.status) : null;
    const visibility = filter.visibility?.length === 1 ? filter.visibility[0] : null;
    const tech = filter.tech ?? [];
    const items = loadAggregates(this.db)
      .filter((a) => {
        const p = a.project;
        if (!filter.includeArchived && !stages && p.stage === 'archived') return false;
        if (stages && !stages.has(p.stage)) return false;
        if (visibility && p.isPublic !== (visibility === 'public')) return false;
        if (tech.length) {
          const slugs = new Set(a.technologies.map((t) => t.slug));
          if (!tech.every((t) => slugs.has(t))) return false;
        }
        return true;
      })
      .map((a) => this.toDto(a, now))
      .filter((p) => {
        if (statuses && !statuses.has(p.monitor.status)) return false;
        if (q) {
          const hay = [
            p.displayName,
            p.publicSlug,
            p.appUrl ?? '',
            p.github ? `${p.github.owner}/${p.github.repo}` : '',
          ]
            .join(' ')
            .toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      });
    return filter.sort ? items.sort(compareBy(filter.sort)) : items;
  }

  create(input: unknown): AdminProjectDto {
    const body = parse(projectCreateBody, input);
    const now = this.ctx.clock.now();
    const id = this.db.transaction((tx) => {
      const slugBase =
        body.nameOverride ??
        body.github?.repo ??
        (body.appUrl ? hostnameOf(body.appUrl).split('.')[0]! : 'project');
      let publicSlug: string;
      if (body.publicSlug) {
        assertSlugFree(tx, body.publicSlug);
        publicSlug = body.publicSlug;
      } else {
        publicSlug = uniqueSlug(tx, slugBase);
      }
      if (body.github) assertRepoFree(tx, body.github.owner, body.github.repo);
      const stage = body.stage ?? 'development';
      const project = tx
        .insert(projects)
        .values({
          publicSlug,
          nameOverride: body.nameOverride ?? null,
          descriptionOverride: body.descriptionOverride ?? null,
          appUrl: body.appUrl ?? null,
          stage,
          isPublic: false,
          monitoringEnabled: stage !== 'archived',
          ...body.monitoring,
          createdAt: now,
          updatedAt: now,
        })
        .returning()
        .get();
      if (body.github) {
        tx.insert(githubRepos)
          .values({
            projectId: project.id,
            owner: body.github.owner,
            repo: body.github.repo,
            branchOverride: body.github.branchOverride,
            ...emptyGithubFields(),
          })
          .run();
      }
      if (body.technologyIds) writeTechnologies(tx, project.id, body.technologyIds);
      if (project.appUrl) this.ctx.monitor.insertState(tx, project, now);
      return project.id;
    });
    if (body.github) this.ctx.github.trigger(id);
    if (body.appUrl) this.ctx.logos.trigger(id);
    return this.getDto(id);
  }

  update(id: number, input: unknown): AdminProjectDto {
    const body = parse(projectPatchBody, input);
    const now = this.ctx.clock.now();
    const urlChanged = this.db.transaction((tx) => {
      const before = tx.select().from(projects).where(eq(projects.id, id)).get();
      if (!before) throw notFound();
      if (body.publicSlug !== undefined) assertSlugFree(tx, body.publicSlug, id);
      const archiving = body.stage === 'archived' && before.stage !== 'archived';
      // Leaving Archived resumes monitoring automatically (ROADMAP §8.7).
      const unarchiving =
        body.stage !== undefined && body.stage !== 'archived' && before.stage === 'archived';
      const after = tx
        .update(projects)
        .set({
          ...(body.nameOverride !== undefined ? { nameOverride: body.nameOverride } : {}),
          ...(body.descriptionOverride !== undefined
            ? { descriptionOverride: body.descriptionOverride }
            : {}),
          ...(body.appUrl !== undefined ? { appUrl: body.appUrl } : {}),
          ...(body.publicSlug !== undefined ? { publicSlug: body.publicSlug } : {}),
          ...(body.stage !== undefined ? { stage: body.stage } : {}),
          ...(body.sortOrder !== undefined ? { sortOrder: body.sortOrder } : {}),
          ...body.monitoring,
          ...(archiving ? { monitoringEnabled: false } : {}),
          ...(unarchiving ? { monitoringEnabled: true } : {}),
          updatedAt: now,
        })
        .where(eq(projects.id, id))
        .returning()
        .get();
      if (!after.appUrl && !after.nameOverride) {
        const gh = tx
          .select({ id: githubRepos.projectId })
          .from(githubRepos)
          .where(eq(githubRepos.projectId, id))
          .get();
        if (!gh)
          throw badRequest('Provide a name, an app URL or a GitHub repository.', {
            nameOverride: 'Required.',
          });
      }
      if (before.appUrl !== after.appUrl) this.ctx.monitor.onUrlChanged(tx, after, before.appUrl, now);
      if (archiving && after.appUrl) this.ctx.monitor.pauseInTx(tx, id, now, 'archived');
      if (unarchiving && after.appUrl) this.ctx.monitor.resumeInTx(tx, id, now);
      return Boolean(after.appUrl) && before.appUrl !== after.appUrl;
    });
    // A new URL means a new site: discover its favicon (ROADMAP §11.3).
    if (urlChanged) this.ctx.logos.trigger(id);
    return this.getDto(id);
  }

  /** Hard delete. Rows cascade; logo files are removed from disk afterwards (ROADMAP §4.13). */
  async delete(id: number) {
    const logoFiles = this.ctx.logos.filesOf(id);
    const res = this.db.delete(projects).where(eq(projects.id, id)).run();
    if (res.changes === 0) throw notFound();
    await this.ctx.logos.unlinkAll(logoFiles);
  }

  setTechnologies(id: number, input: unknown): AdminProjectDto {
    const body = parse(projectTechnologiesBody, input);
    this.db.transaction((tx) => {
      const p = tx.select({ id: projects.id }).from(projects).where(eq(projects.id, id)).get();
      if (!p) throw notFound();
      writeTechnologies(tx, id, body.technologyIds);
      tx.update(projects).set({ updatedAt: this.ctx.clock.now() }).where(eq(projects.id, id)).run();
    });
    return this.getDto(id);
  }

  setGithub(id: number, input: unknown): AdminProjectDto {
    const body = parse(projectGithubBody, input);
    this.db.transaction((tx) => {
      const p = tx.select({ id: projects.id }).from(projects).where(eq(projects.id, id)).get();
      if (!p) throw notFound();
      assertRepoFree(tx, body.owner, body.repo, id);
      const existing = tx.select().from(githubRepos).where(eq(githubRepos.projectId, id)).get();
      const sameRepo = existing && existing.owner === body.owner && existing.repo === body.repo;
      const values = {
        owner: body.owner,
        repo: body.repo,
        branchOverride: body.branchOverride,
        // Keep fetched data only when the same repository is re-saved (e.g. branch change).
        ...(sameRepo ? { commitEtag: null } : emptyGithubFields()),
      };
      if (existing) tx.update(githubRepos).set(values).where(eq(githubRepos.projectId, id)).run();
      else
        tx.insert(githubRepos)
          .values({ projectId: id, ...emptyGithubFields(), ...values })
          .run();
      tx.update(projects).set({ updatedAt: this.ctx.clock.now() }).where(eq(projects.id, id)).run();
    });
    this.ctx.github.trigger(id);
    return this.getDto(id);
  }

  unlinkGithub(id: number): AdminProjectDto {
    this.db.transaction((tx) => {
      const p = tx.select().from(projects).where(eq(projects.id, id)).get();
      if (!p) throw notFound();
      if (!p.appUrl && !p.nameOverride) {
        throw new AppError(
          409,
          'conflict',
          'Set a name or an app URL before unlinking the repository, or delete the project.',
        );
      }
      tx.delete(githubRepos).where(eq(githubRepos.projectId, id)).run();
      tx.update(projects).set({ updatedAt: this.ctx.clock.now() }).where(eq(projects.id, id)).run();
    });
    return this.getDto(id);
  }

  // ─── Visibility (ROADMAP §7) ─────────────────────────────────────────────

  private previewOf(a: ProjectAggregate): PublicPreviewDto {
    const stats = statsInput(this.db, a.project, this.ctx.clock.now());
    return {
      card: toPublicProjectCard(a, stats),
      detail: toPublicProjectDetail(a, stats),
      warnings: publicWarnings(a),
    };
  }

  /** `PUT /projects/:id/visibility`. Returns the new public preview. */
  setVisibility(id: number, input: unknown): PublicPreviewDto {
    const body = parse(visibilityBody, input);
    const a = loadAggregate(this.db, id);
    if (!a) throw notFound();
    // A private or not yet synced repository is never linked publicly (§7.3).
    if (body.showRepoLink && !repoIsPublic(a)) {
      throw badRequest('The repository is private, so it cannot be linked publicly.', {
        showRepoLink: 'Repository is private.',
      });
    }
    const set: Partial<Record<(typeof VISIBILITY_FIELDS)[number] | 'isPublic', boolean>> = {};
    for (const k of ['isPublic', ...VISIBILITY_FIELDS] as const) if (body[k] !== undefined) set[k] = body[k];
    this.db
      .update(projects)
      .set({ ...set, updatedAt: this.ctx.clock.now() })
      .where(eq(projects.id, id))
      .run();
    return this.previewOf(loadAggregate(this.db, id)!);
  }

  /** The public card exactly as visitors see it, optionally with unsaved candidate values merged in. */
  preview(id: number, candidate?: unknown): PublicPreviewDto {
    const a = loadAggregate(this.db, id);
    if (!a) throw notFound();
    if (candidate === undefined) return this.previewOf(a);
    const c = parse(publicPreviewBody, candidate);
    const merged = Object.fromEntries(Object.entries(c).filter(([, v]) => v !== undefined));
    // In memory only: the same builder runs on a merged copy, nothing is persisted (§7.2).
    return this.previewOf({ ...a, project: { ...a.project, ...merged } });
  }
}
