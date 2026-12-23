// Drizzle schema: single source for all tables (ROADMAP §4).
// Conventions: times are UTC epoch milliseconds (INTEGER); booleans are INTEGER 0/1.
import { sql } from 'drizzle-orm';
import {
  type AnySQLiteColumn,
  check,
  index,
  integer,
  primaryKey,
  sqliteTable,
  text,
  uniqueIndex,
} from 'drizzle-orm/sqlite-core';
import {
  CHECK_OUTCOMES,
  ERROR_KINDS,
  GITHUB_ERROR_KINDS,
  GITHUB_SYNC_STATUSES,
  LOGO_MODES,
  MONITOR_DEFAULTS,
  NOTIFICATION_EVENTS,
  NOTIFICATION_STATUSES,
  PAUSE_REASONS,
  STAGES,
  STORED_MONITOR_STATUSES,
} from '../../shared/constants.js';

const inList = (col: string, values: readonly string[]) =>
  sql.raw(`${col} IN (${values.map((v) => `'${v}'`).join(', ')})`);

const bool = (name: string) => integer(name, { mode: 'boolean' });

// ─── Auth ────────────────────────────────────────────────────────────────────

export const adminUsers = sqliteTable('admin_users', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  username: text('username').notNull().unique(),
  passwordHash: text('password_hash').notNull(),
  passwordChangedAt: integer('password_changed_at').notNull(),
  createdAt: integer('created_at').notNull(),
});

export const sessions = sqliteTable(
  'sessions',
  {
    idHash: text('id_hash').primaryKey(),
    userId: integer('user_id')
      .notNull()
      .references(() => adminUsers.id, { onDelete: 'cascade' }),
    csrfToken: text('csrf_token').notNull(),
    createdAt: integer('created_at').notNull(),
    lastSeenAt: integer('last_seen_at').notNull(),
    idleExpiresAt: integer('idle_expires_at').notNull(),
    absoluteExpiresAt: integer('absolute_expires_at').notNull(),
    ip: text('ip'),
    userAgent: text('user_agent'),
  },
  (t) => [index('sessions_expiry_idx').on(t.absoluteExpiresAt)],
);

// ─── Files (logos) ───────────────────────────────────────────────────────────

export const files = sqliteTable(
  'files',
  {
    id: text('id').primaryKey(),
    projectId: integer('project_id')
      .notNull()
      .references((): AnySQLiteColumn => projects.id, { onDelete: 'cascade' }),
    kind: text('kind', { enum: ['logo_upload', 'logo_favicon'] }).notNull(),
    mime: text('mime').notNull(),
    sizeBytes: integer('size_bytes').notNull(),
    sha256: text('sha256').notNull(),
    width: integer('width'),
    height: integer('height'),
    createdAt: integer('created_at').notNull(),
  },
  (t) => [
    index('files_project_idx').on(t.projectId),
    check('files_kind_check', inList('kind', ['logo_upload', 'logo_favicon'])),
  ],
);

// ─── Projects ────────────────────────────────────────────────────────────────

export const projects = sqliteTable(
  'projects',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    publicSlug: text('public_slug').notNull().unique(),
    nameOverride: text('name_override'),
    descriptionOverride: text('description_override'),
    appUrl: text('app_url'),
    stage: text('stage', { enum: STAGES }).notNull().default('development'),
    isPublic: bool('is_public').notNull().default(false),
    sortOrder: integer('sort_order').notNull().default(0),
    logoMode: text('logo_mode', { enum: LOGO_MODES }).notNull().default('auto'),
    logoUploadFileId: text('logo_upload_file_id').references((): AnySQLiteColumn => files.id, {
      onDelete: 'set null',
    }),
    logoFaviconFileId: text('logo_favicon_file_id').references((): AnySQLiteColumn => files.id, {
      onDelete: 'set null',
    }),
    monitoringEnabled: bool('monitoring_enabled').notNull().default(true),
    checkIntervalS: integer('check_interval_s').notNull().default(MONITOR_DEFAULTS.checkIntervalS),
    timeoutMs: integer('timeout_ms').notNull().default(MONITOR_DEFAULTS.timeoutMs),
    degradedThresholdMs: integer('degraded_threshold_ms')
      .notNull()
      .default(MONITOR_DEFAULTS.degradedThresholdMs),
    failureThreshold: integer('failure_threshold').notNull().default(MONITOR_DEFAULTS.failureThreshold),
    showLogo: bool('show_logo').notNull().default(true),
    showName: bool('show_name').notNull().default(true),
    showDescription: bool('show_description').notNull().default(true),
    showAppUrl: bool('show_app_url').notNull().default(true),
    showStack: bool('show_stack').notNull().default(true),
    showStage: bool('show_stage').notNull().default(true),
    showStatus: bool('show_status').notNull().default(true),
    showUptime: bool('show_uptime').notNull().default(false),
    showResponseTime: bool('show_response_time').notNull().default(false),
    showLastCommitTime: bool('show_last_commit_time').notNull().default(false),
    showLastCommitMessage: bool('show_last_commit_message').notNull().default(false),
    showRepoLink: bool('show_repo_link').notNull().default(false),
    createdAt: integer('created_at').notNull(),
    updatedAt: integer('updated_at').notNull(),
  },
  (t) => [
    index('projects_public_idx').on(t.isPublic, t.stage, t.sortOrder),
    check('projects_stage_check', inList('stage', STAGES)),
    check('projects_logo_mode_check', inList('logo_mode', LOGO_MODES)),
  ],
);

export const githubRepos = sqliteTable(
  'github_repos',
  {
    projectId: integer('project_id')
      .primaryKey()
      .references(() => projects.id, { onDelete: 'cascade' }),
    owner: text('owner').notNull(),
    repo: text('repo').notNull(),
    branchOverride: text('branch_override'),
    ghId: integer('gh_id'),
    name: text('name'),
    description: text('description'),
    htmlUrl: text('html_url'),
    // null until the first successful sync → treated as private.
    isPrivate: bool('is_private'),
    defaultBranch: text('default_branch'),
    trackedBranch: text('tracked_branch'),
    lastCommitSha: text('last_commit_sha'),
    lastCommitAt: integer('last_commit_at'),
    lastCommitMessage: text('last_commit_message'),
    lastCommitAuthor: text('last_commit_author'),
    lastCommitUrl: text('last_commit_url'),
    repoEtag: text('repo_etag'),
    commitEtag: text('commit_etag'),
    syncStatus: text('sync_status', { enum: GITHUB_SYNC_STATUSES }).notNull().default('never'),
    syncErrorKind: text('sync_error_kind', { enum: GITHUB_ERROR_KINDS }),
    lastSyncAttemptAt: integer('last_sync_attempt_at'),
    lastSyncSuccessAt: integer('last_sync_success_at'),
  },
  (t) => [
    uniqueIndex('github_repos_owner_repo_idx').on(t.owner, t.repo),
    index('github_sync_due_idx').on(t.lastSyncAttemptAt),
    check('github_sync_status_check', inList('sync_status', GITHUB_SYNC_STATUSES)),
  ],
);

// ─── Monitoring ──────────────────────────────────────────────────────────────

export const monitorState = sqliteTable(
  'monitor_state',
  {
    projectId: integer('project_id')
      .primaryKey()
      .references(() => projects.id, { onDelete: 'cascade' }),
    status: text('status', { enum: STORED_MONITOR_STATUSES }).notNull().default('pending'),
    consecutiveFailures: integer('consecutive_failures').notNull().default(0),
    consecutiveSlow: integer('consecutive_slow').notNull().default(0),
    firstFailureAt: integer('first_failure_at'),
    lastFailureKind: text('last_failure_kind', { enum: ERROR_KINDS }),
    nextCheckAt: integer('next_check_at'),
    lastCheckAt: integer('last_check_at'),
    lastResponseMs: integer('last_response_ms'),
    lastHttpStatus: integer('last_http_status'),
    openIncidentId: integer('open_incident_id').references((): AnySQLiteColumn => incidents.id, {
      onDelete: 'set null',
    }),
    statusChangedAt: integer('status_changed_at'),
  },
  (t) => [
    index('monitor_due_idx').on(t.nextCheckAt),
    check('monitor_status_check', inList('status', STORED_MONITOR_STATUSES)),
  ],
);

export const checks = sqliteTable(
  'checks',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    projectId: integer('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    checkedAt: integer('checked_at').notNull(),
    outcome: text('outcome', { enum: CHECK_OUTCOMES }).notNull(),
    httpStatus: integer('http_status'),
    responseMs: integer('response_ms'),
    errorKind: text('error_kind', { enum: ERROR_KINDS }),
    errorDetail: text('error_detail'),
    isConfirmation: bool('is_confirmation').notNull().default(false),
    isManual: bool('is_manual').notNull().default(false),
  },
  (t) => [
    index('checks_project_time_idx').on(t.projectId, t.checkedAt),
    index('checks_time_idx').on(t.checkedAt),
    check('checks_outcome_check', inList('outcome', CHECK_OUTCOMES)),
  ],
);

export const checkRollupsHourly = sqliteTable(
  'check_rollups_hourly',
  {
    projectId: integer('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    hourStart: integer('hour_start').notNull(),
    coveredMs: integer('covered_ms').notNull(),
    downMs: integer('down_ms').notNull(),
    degradedMs: integer('degraded_ms').notNull(),
    pausedMs: integer('paused_ms').notNull(),
    gapMs: integer('gap_ms').notNull(),
    checkCount: integer('check_count').notNull(),
    failCount: integer('fail_count').notNull(),
    rtCount: integer('rt_count').notNull(),
    rtSumMs: integer('rt_sum_ms').notNull(),
    rtMinMs: integer('rt_min_ms'),
    rtMaxMs: integer('rt_max_ms'),
    rtP95Ms: integer('rt_p95_ms'),
  },
  (t) => [primaryKey({ columns: [t.projectId, t.hourStart] }), index('rollups_hour_idx').on(t.hourStart)],
);

export const incidents = sqliteTable(
  'incidents',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    projectId: integer('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    startedAt: integer('started_at').notNull(),
    confirmedAt: integer('confirmed_at').notNull(),
    resolvedAt: integer('resolved_at'),
    causeKind: text('cause_kind', { enum: ERROR_KINDS }).notNull(),
    causeHttpStatus: integer('cause_http_status'),
    causeDetail: text('cause_detail'),
    lastErrorKind: text('last_error_kind', { enum: ERROR_KINDS }),
    failedCheckCount: integer('failed_check_count').notNull().default(0),
    closedByPause: bool('closed_by_pause').notNull().default(false),
  },
  (t) => [
    index('incidents_project_time_idx').on(t.projectId, t.startedAt),
    index('incidents_open_idx').on(t.resolvedAt),
    uniqueIndex('incidents_one_open_idx').on(t.projectId).where(sql`resolved_at IS NULL`),
  ],
);

export const notifications = sqliteTable(
  'notifications',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    incidentId: integer('incident_id')
      .notNull()
      .references(() => incidents.id, { onDelete: 'cascade' }),
    event: text('event', { enum: NOTIFICATION_EVENTS }).notNull(),
    status: text('status', { enum: NOTIFICATION_STATUSES }).notNull().default('pending'),
    attempts: integer('attempts').notNull().default(0),
    nextAttemptAt: integer('next_attempt_at').notNull(),
    lastError: text('last_error'),
    sentAt: integer('sent_at'),
    createdAt: integer('created_at').notNull(),
  },
  (t) => [
    uniqueIndex('notifications_incident_event_idx').on(t.incidentId, t.event),
    index('notifications_due_idx').on(t.status, t.nextAttemptAt),
    check('notifications_event_check', inList('event', NOTIFICATION_EVENTS)),
    check('notifications_status_check', inList('status', NOTIFICATION_STATUSES)),
  ],
);

export const monitorPauses = sqliteTable(
  'monitor_pauses',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    projectId: integer('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    startedAt: integer('started_at').notNull(),
    endedAt: integer('ended_at'),
    reason: text('reason', { enum: PAUSE_REASONS }).notNull(),
  },
  (t) => [
    index('monitor_pauses_project_idx').on(t.projectId, t.startedAt),
    uniqueIndex('monitor_pauses_one_open_idx').on(t.projectId).where(sql`ended_at IS NULL`),
    check('monitor_pauses_reason_check', inList('reason', PAUSE_REASONS)),
  ],
);

export const systemGaps = sqliteTable(
  'system_gaps',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    startedAt: integer('started_at').notNull(),
    endedAt: integer('ended_at').notNull(),
  },
  (t) => [index('system_gaps_time_idx').on(t.startedAt)],
);

// ─── Technologies ────────────────────────────────────────────────────────────

export const technologies = sqliteTable('technologies', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  slug: text('slug').notNull().unique(),
  name: text('name').notNull(),
  iconSvgPath: text('icon_svg_path'),
  iconHex: text('icon_hex'),
  isCustom: bool('is_custom').notNull().default(false),
  createdAt: integer('created_at').notNull(),
});

export const projectTechnologies = sqliteTable(
  'project_technologies',
  {
    projectId: integer('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    technologyId: integer('technology_id')
      .notNull()
      .references(() => technologies.id, { onDelete: 'cascade' }),
    position: integer('position').notNull().default(0),
  },
  (t) => [
    primaryKey({ columns: [t.projectId, t.technologyId] }),
    index('project_technologies_tech_idx').on(t.technologyId),
  ],
);

// ─── Key/value ───────────────────────────────────────────────────────────────

export const appKv = sqliteTable('app_kv', {
  key: text('key').primaryKey(),
  value: text('value').notNull(),
  updatedAt: integer('updated_at').notNull(),
});

export type ProjectRow = typeof projects.$inferSelect;
export type GithubRepoRow = typeof githubRepos.$inferSelect;
export type MonitorStateRow = typeof monitorState.$inferSelect;
export type CheckRow = typeof checks.$inferSelect;
export type IncidentRow = typeof incidents.$inferSelect;
export type NotificationRow = typeof notifications.$inferSelect;
export type TechnologyRow = typeof technologies.$inferSelect;
export type RollupRow = typeof checkRollupsHourly.$inferSelect;
export type FileRow = typeof files.$inferSelect;
