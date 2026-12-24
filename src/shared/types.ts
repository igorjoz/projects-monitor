// Response DTO types for the admin API. Public DTOs live in schemas/public.ts (added in M10).
import type {
  CheckOutcome,
  ErrorKind,
  GithubErrorKind,
  GithubSyncStatus,
  LogoMode,
  MonitorStatus,
  NotificationEvent,
  NotificationStatus,
  Range,
  SegmentState,
  Stage,
  VisibilityField,
} from './constants.js';

export interface TechnologyDto {
  id: number;
  slug: string;
  name: string;
  iconPath: string | null;
  hex: string | null;
  isCustom: boolean;
  usageCount?: number;
}

export interface MonitorStateDto {
  status: MonitorStatus;
  /** True while an unconfirmed failure streak is being verified. */
  verifying: boolean;
  consecutiveFailures: number;
  lastCheckAt: number | null;
  lastResponseMs: number | null;
  lastHttpStatus: number | null;
  lastFailureKind: ErrorKind | null;
  nextCheckAt: number | null;
  statusChangedAt: number | null;
  openIncidentId: number | null;
}

export interface GithubCommitDto {
  sha: string;
  at: number;
  message: string;
  author: string | null;
  url: string | null;
}

export interface GithubDto {
  owner: string;
  repo: string;
  branchOverride: string | null;
  name: string | null;
  description: string | null;
  htmlUrl: string | null;
  isPrivate: boolean | null;
  defaultBranch: string | null;
  trackedBranch: string | null;
  lastCommit: GithubCommitDto | null;
  syncStatus: GithubSyncStatus;
  syncErrorKind: GithubErrorKind | null;
  lastSyncAttemptAt: number | null;
  lastSyncSuccessAt: number | null;
}

export interface MonitoringConfigDto {
  enabled: boolean;
  checkIntervalS: number;
  timeoutMs: number;
  degradedThresholdMs: number;
  failureThreshold: number;
}

export interface LogoFileDto {
  /** `/api/logos/<id>?v=<hash>`: access-checked, changes with the content. */
  url: string;
  mime: string;
  width: number | null;
  height: number | null;
  createdAt: number;
}

/** The resolved logo (ROADMAP §11.1). `url: null` = initials, rendered client-side. */
export interface ProjectLogoDto {
  mode: LogoMode;
  url: string | null;
  upload: LogoFileDto | null;
  favicon: LogoFileDto | null;
}

export interface AdminProjectDto {
  id: number;
  publicSlug: string;
  displayName: string;
  displayDescription: string | null;
  nameOverride: string | null;
  descriptionOverride: string | null;
  appUrl: string | null;
  stage: Stage;
  isPublic: boolean;
  sortOrder: number;
  logoMode: LogoMode;
  logo: ProjectLogoDto;
  monitoring: MonitoringConfigDto;
  monitor: MonitorStateDto;
  github: GithubDto | null;
  technologies: TechnologyDto[];
  visibility: Record<VisibilityField, boolean>;
  uptime7d: number | null;
  /** Same figure as the 30d uptime on the details page and the public card. */
  uptime30d: number | null;
  createdAt: number;
  updatedAt: number;
}

export interface CheckDto {
  id: number;
  checkedAt: number;
  outcome: CheckOutcome;
  httpStatus: number | null;
  responseMs: number | null;
  errorKind: ErrorKind | null;
  errorDetail: string | null;
  isConfirmation: boolean;
  isManual: boolean;
}

export interface ManualCheckResultDto {
  check: CheckDto;
  monitor: MonitorStateDto;
}

export interface NotificationSummaryDto {
  id: number;
  status: NotificationStatus;
  attempts: number;
  lastError: string | null;
  sentAt: number | null;
}

export interface IncidentDto {
  id: number;
  projectId: number;
  projectName: string;
  projectSlug: string;
  startedAt: number;
  confirmedAt: number;
  resolvedAt: number | null;
  durationMs: number;
  causeKind: ErrorKind;
  causeHttpStatus: number | null;
  causeDetail: string | null;
  lastErrorKind: ErrorKind | null;
  failedCheckCount: number;
  /** True when a monitor-offline period overlaps the incident. */
  overlapsMonitorGap: boolean;
  /** True when the incident was closed because monitoring was paused or the URL changed. */
  closedByPause: boolean;
  notifications: Partial<Record<NotificationEvent, NotificationSummaryDto>>;
}

export interface Paginated<T> {
  items: T[];
  nextCursor: string | null;
}

export interface UptimeSegmentDto {
  start: number;
  end: number;
  state: SegmentState;
  uptime: number | null;
  downMs: number;
  coverage: number;
}

export interface UptimeDto {
  range: Range;
  /** Set when monitoring started inside the range: the summary figures cover [since, now). */
  since: number | null;
  percent: number | null;
  coverage: number;
  coveredMs: number;
  downMs: number;
  degradedMs: number;
  pausedMs: number;
  gapMs: number;
  segments: UptimeSegmentDto[];
}

export interface ResponsePointDto {
  t: number;
  end: number;
  avgMs: number | null;
  minMs: number | null;
  maxMs: number | null;
  p95Ms: number | null;
  failCount: number;
  hasDowntime: boolean;
}

export interface ResponseSeriesDto {
  range: Range;
  thresholdMs: number;
  summary: { lastMs: number | null; avgMs: number | null; minMs: number | null; maxMs: number | null };
  points: ResponsePointDto[];
}

export interface OverviewDto {
  counts: Record<MonitorStatus, number> & { total: number; archived: number };
  activeIncidents: IncidentDto[];
  recentCommits: {
    projectId: number;
    projectName: string;
    logoMode: LogoMode;
    logoUrl: string | null;
    projectSlug: string;
    sha: string;
    at: number;
    message: string;
  }[];
  monitor: { lastTickAt: number | null; jobsEnabled: boolean };
  github: {
    configured: boolean;
    tokenExpiresAt: number | null;
    lastAuthErrorAt: number | null;
  };
  smtp: { configured: boolean };
}

export interface GithubStatusDto {
  configured: boolean;
  /** The token authenticated successfully on the last (cached) `GET /user`. */
  valid: boolean;
  login: string | null;
  /** Why `valid` is false, when known. */
  error: GithubErrorKind | null;
  tokenExpiresAt: number | null;
  rateLimit: { remaining: number | null; resetAt: number | null };
  lastAuthErrorAt: number | null;
}

export interface GithubRepoOptionDto {
  owner: string;
  repo: string;
  isPrivate: boolean;
  defaultBranch: string;
  description: string | null;
  pushedAt: number | null;
}

export interface JobStatusDto {
  name: string;
  schedule: string;
  running: boolean;
  lastStartedAt: number | null;
  lastFinishedAt: number | null;
  lastDurationMs: number | null;
  lastError: string | null;
}

export interface SystemDto {
  version: string;
  startedAt: number;
  jobs: JobStatusDto[];
  db: { sizeBytes: number; walBytes: number; rows: Record<string, number> };
  systemGaps: { startedAt: number; endedAt: number }[];
  heartbeatConfigured: boolean;
  smtpConfigured: boolean;
  githubConfigured: boolean;
  monitor: {
    lastTickAt: number | null;
    /** How overdue the most overdue active check is; `null` with nothing monitored. */
    tickLagMs: number | null;
    /** Averaged over the last 10 minutes. */
    checksPerMinute: number;
    inFlight: number;
  };
}

export interface SimpleIconHit {
  slug: string;
  title: string;
  hex: string;
  path: string;
}

/** `GET|POST /api/admin/projects/:id/public-preview` (ROADMAP §5.4): the same builder as the public API. */
export interface PublicPreviewDto {
  card: import('./schemas/public.js').PublicProjectCard | null;
  detail: import('./schemas/public.js').PublicProjectDetail | null;
  warnings: string[];
}
