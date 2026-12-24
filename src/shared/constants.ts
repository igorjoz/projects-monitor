// Shared domain constants. Imported by server and web. No Node or DOM APIs here.

export const STAGES = [
  'idea',
  'development',
  'mvp',
  'beta',
  'production',
  'maintenance',
  'archived',
] as const;
export type Stage = (typeof STAGES)[number];

export const STAGE_LABELS: Record<Stage, string> = {
  idea: 'Idea',
  development: 'Development',
  mvp: 'MVP',
  beta: 'Beta',
  production: 'Production',
  maintenance: 'Maintenance',
  archived: 'Archived',
};

/** Statuses stored in monitor_state. */
export const STORED_MONITOR_STATUSES = ['pending', 'operational', 'degraded', 'down', 'paused'] as const;
export type StoredMonitorStatus = (typeof STORED_MONITOR_STATUSES)[number];

/** All statuses, including the derived `not_monitored` (no URL configured). */
export const MONITOR_STATUSES = [...STORED_MONITOR_STATUSES, 'not_monitored'] as const;
export type MonitorStatus = (typeof MONITOR_STATUSES)[number];

export const MONITOR_STATUS_LABELS: Record<MonitorStatus, string> = {
  operational: 'Operational',
  degraded: 'Degraded',
  down: 'Down',
  pending: 'Pending',
  paused: 'Paused',
  not_monitored: 'Not monitored',
};

/** Worst first: the order used by the admin list's "Status" sort (ROADMAP §5.4). */
export const MONITOR_STATUS_SEVERITY: Record<MonitorStatus, number> = {
  down: 0,
  degraded: 1,
  pending: 2,
  operational: 3,
  paused: 4,
  not_monitored: 5,
};

/** Sort keys of `GET /api/admin/projects?sort=` (DESIGN §10.3). */
export const ADMIN_PROJECT_SORTS = ['name', 'status', 'lastCommit', 'uptime30d', 'created'] as const;
export type AdminProjectSort = (typeof ADMIN_PROJECT_SORTS)[number];

export const ADMIN_PROJECT_SORT_LABELS: Record<AdminProjectSort, string> = {
  name: 'Name',
  status: 'Status',
  lastCommit: 'Last commit',
  uptime30d: 'Uptime 30d',
  created: 'Created',
};

export const PROJECT_VISIBILITIES = ['public', 'private'] as const;
export type ProjectVisibility = (typeof PROJECT_VISIBILITIES)[number];

export const CHECK_OUTCOMES = ['up', 'slow', 'fail'] as const;
export type CheckOutcome = (typeof CHECK_OUTCOMES)[number];

export const ERROR_KINDS = [
  'timeout',
  'dns',
  'tls',
  'connection_refused',
  'connection_reset',
  'host_unreachable',
  'http_status',
  'too_many_redirects',
  'invalid_redirect',
  'blocked_target',
  'invalid_url',
  'body_too_large',
  'unknown',
] as const;
export type ErrorKind = (typeof ERROR_KINDS)[number];

export const ERROR_KIND_LABELS: Record<ErrorKind, string> = {
  timeout: 'Timeout',
  dns: 'DNS lookup failed',
  tls: 'TLS/SSL error',
  connection_refused: 'Connection refused',
  connection_reset: 'Connection reset',
  host_unreachable: 'Host unreachable',
  http_status: 'HTTP error',
  too_many_redirects: 'Too many redirects',
  invalid_redirect: 'Invalid redirect',
  blocked_target: 'Blocked: non-public address',
  invalid_url: 'Invalid URL',
  body_too_large: 'Response too large',
  unknown: 'Unknown error',
};

export const RANGES = ['24h', '7d', '30d'] as const;
export type Range = (typeof RANGES)[number];

export const SEGMENT_STATES = ['up', 'degraded', 'down', 'no_data', 'paused', 'offline'] as const;
export type SegmentState = (typeof SEGMENT_STATES)[number];

export const LOGO_MODES = ['auto', 'upload', 'favicon', 'initials'] as const;
export type LogoMode = (typeof LOGO_MODES)[number];
export const LOGO_MODE_LABELS: Record<LogoMode, string> = {
  auto: 'Auto',
  upload: 'Uploaded logo',
  favicon: 'Favicon',
  initials: 'Initials',
};

export const NOTIFICATION_EVENTS = ['down', 'recovered'] as const;
export type NotificationEvent = (typeof NOTIFICATION_EVENTS)[number];

export const NOTIFICATION_STATUSES = ['pending', 'sent', 'failed', 'cancelled', 'skipped'] as const;
export type NotificationStatus = (typeof NOTIFICATION_STATUSES)[number];

export const PAUSE_REASONS = ['manual', 'archived', 'url_changed'] as const;
export type PauseReason = (typeof PAUSE_REASONS)[number];

export const GITHUB_SYNC_STATUSES = ['never', 'ok', 'error'] as const;
export type GithubSyncStatus = (typeof GITHUB_SYNC_STATUSES)[number];

export const GITHUB_ERROR_KINDS = [
  'auth',
  'not_found',
  'empty',
  'branch_missing',
  'rate_limited',
  'network',
  'unknown',
] as const;
export type GithubErrorKind = (typeof GITHUB_ERROR_KINDS)[number];

/** Short labels for GitHub sync errors, e.g. "Last sync failed: rate limited". */
export const GITHUB_ERROR_KIND_LABELS: Record<GithubErrorKind, string> = {
  auth: 'token invalid or expired',
  not_found: 'repository not found or no access',
  empty: 'no commits yet',
  branch_missing: 'branch not found',
  rate_limited: 'rate limited',
  network: "GitHub couldn't be reached",
  unknown: 'unknown error',
};

/** Warn about the GitHub token this long before it expires (ROADMAP §10.1). */
export const GITHUB_TOKEN_WARN_MS = 14 * 24 * 3_600_000;

/** Per-field public visibility flags (column names on `projects`). */
export const VISIBILITY_FIELDS = [
  'showLogo',
  'showName',
  'showDescription',
  'showAppUrl',
  'showStack',
  'showStage',
  'showStatus',
  'showUptime',
  'showResponseTime',
  'showLastCommitTime',
  'showLastCommitMessage',
  'showRepoLink',
] as const;
export type VisibilityField = (typeof VISIBILITY_FIELDS)[number];

/** Monitoring defaults and limits (ROADMAP §4.3). */
export const MONITOR_DEFAULTS = {
  checkIntervalS: 60,
  timeoutMs: 10_000,
  degradedThresholdMs: 1500,
  failureThreshold: 2,
} as const;

export const MONITOR_LIMITS = {
  checkIntervalS: { min: 30, max: 3600 },
  timeoutMs: { min: 1000, max: 30_000 },
  degradedThresholdMs: { min: 100, max: 30_000 },
  failureThreshold: { min: 1, max: 5 },
} as const;

/** Delay before a confirmation re-check after an unconfirmed failure. */
export const CONFIRMATION_RECHECK_MS = 20_000;
/** Consecutive slow successes needed for `degraded`. */
export const DEGRADED_SLOW_STREAK = 2;
/** Minimum gap between manual check / sync requests per project. */
export const MANUAL_ACTION_THROTTLE_MS = 10_000;

export const RANGE_CONFIG: Record<Range, { durationMs: number; segmentMs: number; segments: number }> = {
  '24h': { durationMs: 24 * 3_600_000, segmentMs: 30 * 60_000, segments: 48 },
  '7d': { durationMs: 7 * 24 * 3_600_000, segmentMs: 3 * 3_600_000, segments: 56 },
  '30d': { durationMs: 30 * 24 * 3_600_000, segmentMs: 24 * 3_600_000, segments: 30 },
};
