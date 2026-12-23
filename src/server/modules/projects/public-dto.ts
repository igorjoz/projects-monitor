// The single public DTO builder (ROADMAP §7.2). Public routes and the admin preview both use it,
// so the preview is exactly what visitors get. Allow-list only: every field is copied explicitly,
// guarded by its show_* flag and the rules in §7.3–§7.4. Nothing is spread from a DB row.
import type { Range } from '../../../shared/constants.js';
import { initialsOf } from '../../../shared/format.js';
import type {
  PublicBarState,
  PublicProjectCard,
  PublicProjectDetail,
  PublicTechnology,
} from '../../../shared/schemas/public.js';
import type { ResponseSeriesDto, UptimeDto, UptimeSegmentDto } from '../../../shared/types.js';
import type { Db } from '../../db/client.js';
import type { ProjectRow, TechnologyRow } from '../../db/schema.js';
import { toProjectLogoDto } from '../logos/service.js';
import { responseSeriesForRange, uptimeForRange } from '../monitoring/stats-repo.js';
import { displayDescription, displayName } from './display.js';
import { type ProjectAggregate, toMonitorStateDto } from './repo.js';

/** Monitoring figures, computed only when a flag actually exposes them. */
export interface PublicStatsInput {
  uptime(range: Range): UptimeDto;
  response24h(): ResponseSeriesDto;
}

/** Lazily computed, memoised stats for one project. */
export function statsInput(db: Db, p: ProjectRow, now: number): PublicStatsInput {
  const uptimes = new Map<Range, UptimeDto>();
  let rt: ResponseSeriesDto | undefined;
  return {
    uptime(range) {
      let u = uptimes.get(range);
      if (!u) {
        u = uptimeForRange(db, p, range, now);
        uptimes.set(range, u);
      }
      return u;
    },
    response24h() {
      rt ??= responseSeriesForRange(db, p, '24h', now);
      return rt;
    },
  };
}

/** A no-data segment that ends before the first check is "not monitored yet", not a gap. */
export function publicBarState(s: UptimeSegmentDto, since: number | null): PublicBarState {
  return s.state === 'no_data' && since !== null && s.end <= since ? 'before' : s.state;
}

/** Repo visibility: anything but a confirmed public repository is treated as private (§7.3). */
export const repoIsPublic = (a: ProjectAggregate) => a.github?.isPrivate === false;

const isMonitored = (p: ProjectRow) => Boolean(p.appUrl);

export function publicTechnology(t: TechnologyRow): PublicTechnology {
  return {
    slug: t.slug,
    name: t.name,
    ...(t.iconSvgPath ? { iconPath: t.iconSvgPath } : {}),
    ...(t.iconHex ? { hex: t.iconHex } : {}),
  };
}

export function toPublicProjectCard(a: ProjectAggregate, stats: PublicStatsInput): PublicProjectCard | null {
  const p = a.project;
  if (!p.isPublic) return null;
  const card: PublicProjectCard = { slug: p.publicSlug };

  const name = displayName(p, a.github);
  if (p.showName) card.name = name;
  if (p.showDescription) {
    const description = displayDescription(p, a.github);
    if (description) card.description = description;
  }
  if (p.showLogo) {
    const url = toProjectLogoDto(p, a.logoFiles).url;
    // Initials would leak a hidden name: without the name the client shows a neutral glyph.
    if (url) card.logo = { url };
    else if (p.showName) card.logo = { initials: initialsOf(name) };
  }
  if (p.showAppUrl && p.appUrl) card.appUrl = p.appUrl;
  if (p.showStage) card.stage = p.stage;
  if (p.showStack) card.technologies = a.technologies.map(publicTechnology);
  // Down reasons, HTTP codes and the "verifying" hint are never public (§7.4).
  if (p.showStatus) card.status = toMonitorStateDto(p, a.state).status;
  if (p.showUptime && isMonitored(p)) {
    const u = stats.uptime('30d');
    card.uptime30d = u.percent;
    card.uptimeDays = u.segments.map((s) => publicBarState(s, u.since));
  }
  if (p.showResponseTime && isMonitored(p)) card.lastResponseMs = a.state?.lastResponseMs ?? null;

  const commit = a.github?.lastCommitAt ? a.github : null;
  if (p.showLastCommitTime && commit?.lastCommitAt) card.lastCommitAt = commit.lastCommitAt;
  // Allowed for private repositories too, behind its own flag; the editor warns (§7.3).
  if (p.showLastCommitMessage && commit?.lastCommitMessage) card.lastCommitMessage = commit.lastCommitMessage;
  // A private (or not yet synced) repository is never linked.
  if (p.showRepoLink && repoIsPublic(a) && a.github?.htmlUrl) card.repoUrl = a.github.htmlUrl;
  return card;
}

export function toPublicProjectDetail(
  a: ProjectAggregate,
  stats: PublicStatsInput,
): PublicProjectDetail | null {
  const card = toPublicProjectCard(a, stats);
  if (!card) return null;
  const p = a.project;
  const detail: PublicProjectDetail = { ...card };
  if (p.showUptime && isMonitored(p)) {
    detail.uptime = {
      '24h': stats.uptime('24h').percent,
      '7d': stats.uptime('7d').percent,
      '30d': stats.uptime('30d').percent,
    };
  }
  if (p.showResponseTime && isMonitored(p)) {
    const { avgMs, minMs, maxMs } = stats.response24h().summary;
    detail.responseStats24h = { avgMs, minMs, maxMs };
  }
  return detail;
}

/** Editor warnings for what the public card would reveal (§7.3, DESIGN §10.5). */
export function publicWarnings(a: ProjectAggregate): string[] {
  const p = a.project;
  if (!p.isPublic) return ['This project is private.'];
  const warnings: string[] = [];
  const privateRepo = a.github !== null && !repoIsPublic(a);
  if (privateRepo && p.showName && !p.nameOverride && a.github?.name) {
    warnings.push('The repository name will be shown publicly.');
  }
  if (privateRepo && p.showDescription && !p.descriptionOverride && a.github?.description) {
    warnings.push('The repository description will be shown publicly.');
  }
  if (privateRepo && p.showLastCommitMessage) {
    warnings.push('Commit messages from private repositories may reveal internal details.');
  }
  if (!p.showName) warnings.push('The name is hidden: the card shows "Unnamed project".');
  return warnings;
}
