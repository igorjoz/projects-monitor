import { and, asc, eq, inArray, type SQL } from 'drizzle-orm';
import { VISIBILITY_FIELDS, type VisibilityField } from '../../../shared/constants.js';
import type { AdminProjectDto, GithubDto, MonitorStateDto, TechnologyDto } from '../../../shared/types.js';
import type { Db } from '../../db/client.js';
import {
  type FileRow,
  type GithubRepoRow,
  githubRepos,
  type MonitorStateRow,
  monitorState,
  type ProjectRow,
  projects,
  projectTechnologies,
  type TechnologyRow,
  technologies,
} from '../../db/schema.js';
import { loadLogoFiles, toProjectLogoDto } from '../logos/service.js';
import { displayDescription, displayName } from './display.js';

export interface ProjectAggregate {
  project: ProjectRow;
  github: GithubRepoRow | null;
  state: MonitorStateRow | null;
  technologies: TechnologyRow[];
  /** Logo files referenced by the project (upload and favicon). */
  logoFiles: Map<string, FileRow>;
}

export function toTechnologyDto(t: TechnologyRow): TechnologyDto {
  return {
    id: t.id,
    slug: t.slug,
    name: t.name,
    iconPath: t.iconSvgPath,
    hex: t.iconHex,
    isCustom: t.isCustom,
  };
}

/**
 * Loads projects with their GitHub repo, monitor state and ordered technologies.
 * `where` narrows the project rows in SQL (the public routes pass `is_public = 1`).
 */
export function loadAggregates(db: Db, ids?: number[], where?: SQL): ProjectAggregate[] {
  const base = db
    .select({ project: projects, github: githubRepos, state: monitorState })
    .from(projects)
    .leftJoin(githubRepos, eq(githubRepos.projectId, projects.id))
    .leftJoin(monitorState, eq(monitorState.projectId, projects.id));
  const conds = [ids ? inArray(projects.id, ids) : undefined, where].filter((c): c is SQL => Boolean(c));
  const rows = (conds.length ? base.where(conds.length === 1 ? conds[0] : and(...conds)) : base)
    .orderBy(asc(projects.sortOrder), asc(projects.id))
    .all();
  if (rows.length === 0) return [];
  const techRows = db
    .select({ projectId: projectTechnologies.projectId, tech: technologies })
    .from(projectTechnologies)
    .innerJoin(technologies, eq(technologies.id, projectTechnologies.technologyId))
    .where(
      inArray(
        projectTechnologies.projectId,
        rows.map((r) => r.project.id),
      ),
    )
    .orderBy(asc(projectTechnologies.position))
    .all();
  const logoFiles = loadLogoFiles(
    db,
    rows.map((r) => r.project),
  );
  return rows.map((r) => ({
    project: r.project,
    github: r.github,
    state: r.state,
    technologies: techRows.filter((t) => t.projectId === r.project.id).map((t) => t.tech),
    logoFiles,
  }));
}

export function loadAggregate(db: Db, id: number): ProjectAggregate | null {
  return loadAggregates(db, [id])[0] ?? null;
}

export function toMonitorStateDto(p: ProjectRow, s: MonitorStateRow | null): MonitorStateDto {
  if (!p.appUrl || !s) {
    return {
      status: 'not_monitored',
      verifying: false,
      consecutiveFailures: 0,
      lastCheckAt: null,
      lastResponseMs: null,
      lastHttpStatus: null,
      lastFailureKind: null,
      nextCheckAt: null,
      statusChangedAt: null,
      openIncidentId: null,
    };
  }
  return {
    status: s.status,
    verifying: s.status !== 'down' && s.consecutiveFailures > 0,
    consecutiveFailures: s.consecutiveFailures,
    lastCheckAt: s.lastCheckAt,
    lastResponseMs: s.lastResponseMs,
    lastHttpStatus: s.lastHttpStatus,
    lastFailureKind: s.lastFailureKind,
    nextCheckAt: s.nextCheckAt,
    statusChangedAt: s.statusChangedAt,
    openIncidentId: s.openIncidentId,
  };
}

export function toGithubDto(g: GithubRepoRow | null): GithubDto | null {
  if (!g) return null;
  return {
    owner: g.owner,
    repo: g.repo,
    branchOverride: g.branchOverride,
    name: g.name,
    description: g.description,
    htmlUrl: g.htmlUrl,
    isPrivate: g.isPrivate,
    defaultBranch: g.defaultBranch,
    trackedBranch: g.trackedBranch,
    lastCommit:
      g.lastCommitSha && g.lastCommitAt
        ? {
            sha: g.lastCommitSha,
            at: g.lastCommitAt,
            message: g.lastCommitMessage ?? '',
            author: g.lastCommitAuthor,
            url: g.lastCommitUrl,
          }
        : null,
    syncStatus: g.syncStatus,
    syncErrorKind: g.syncErrorKind,
    lastSyncAttemptAt: g.lastSyncAttemptAt,
    lastSyncSuccessAt: g.lastSyncSuccessAt,
  };
}

export function visibilityOf(p: ProjectRow): Record<VisibilityField, boolean> {
  return Object.fromEntries(VISIBILITY_FIELDS.map((f) => [f, p[f]])) as Record<VisibilityField, boolean>;
}

export function toAdminProjectDto(
  a: ProjectAggregate,
  extra: { uptime7d?: number | null; uptime30d?: number | null } = {},
): AdminProjectDto {
  const { project: p, github } = a;
  return {
    id: p.id,
    publicSlug: p.publicSlug,
    displayName: displayName(p, github),
    displayDescription: displayDescription(p, github),
    nameOverride: p.nameOverride,
    descriptionOverride: p.descriptionOverride,
    appUrl: p.appUrl,
    stage: p.stage,
    isPublic: p.isPublic,
    sortOrder: p.sortOrder,
    logoMode: p.logoMode,
    logo: toProjectLogoDto(p, a.logoFiles),
    monitoring: {
      enabled: p.monitoringEnabled,
      checkIntervalS: p.checkIntervalS,
      timeoutMs: p.timeoutMs,
      degradedThresholdMs: p.degradedThresholdMs,
      failureThreshold: p.failureThreshold,
    },
    monitor: toMonitorStateDto(p, a.state),
    github: toGithubDto(github),
    technologies: a.technologies.map(toTechnologyDto),
    visibility: visibilityOf(p),
    uptime7d: extra.uptime7d ?? null,
    uptime30d: extra.uptime30d ?? null,
    createdAt: p.createdAt,
    updatedAt: p.updatedAt,
  };
}
