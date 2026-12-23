CREATE TABLE `admin_users` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`username` text NOT NULL,
	`password_hash` text NOT NULL,
	`password_changed_at` integer NOT NULL,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `admin_users_username_unique` ON `admin_users` (`username`);--> statement-breakpoint
CREATE TABLE `app_kv` (
	`key` text PRIMARY KEY NOT NULL,
	`value` text NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `check_rollups_hourly` (
	`project_id` integer NOT NULL,
	`hour_start` integer NOT NULL,
	`covered_ms` integer NOT NULL,
	`down_ms` integer NOT NULL,
	`degraded_ms` integer NOT NULL,
	`paused_ms` integer NOT NULL,
	`gap_ms` integer NOT NULL,
	`check_count` integer NOT NULL,
	`fail_count` integer NOT NULL,
	`rt_count` integer NOT NULL,
	`rt_sum_ms` integer NOT NULL,
	`rt_min_ms` integer,
	`rt_max_ms` integer,
	`rt_p95_ms` integer,
	PRIMARY KEY(`project_id`, `hour_start`),
	FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `rollups_hour_idx` ON `check_rollups_hourly` (`hour_start`);--> statement-breakpoint
CREATE TABLE `checks` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`project_id` integer NOT NULL,
	`checked_at` integer NOT NULL,
	`outcome` text NOT NULL,
	`http_status` integer,
	`response_ms` integer,
	`error_kind` text,
	`error_detail` text,
	`is_confirmation` integer DEFAULT false NOT NULL,
	`is_manual` integer DEFAULT false NOT NULL,
	FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "checks_outcome_check" CHECK(outcome IN ('up', 'slow', 'fail'))
);
--> statement-breakpoint
CREATE INDEX `checks_project_time_idx` ON `checks` (`project_id`,`checked_at`);--> statement-breakpoint
CREATE INDEX `checks_time_idx` ON `checks` (`checked_at`);--> statement-breakpoint
CREATE TABLE `files` (
	`id` text PRIMARY KEY NOT NULL,
	`project_id` integer NOT NULL,
	`kind` text NOT NULL,
	`mime` text NOT NULL,
	`size_bytes` integer NOT NULL,
	`sha256` text NOT NULL,
	`width` integer,
	`height` integer,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "files_kind_check" CHECK(kind IN ('logo_upload', 'logo_favicon'))
);
--> statement-breakpoint
CREATE INDEX `files_project_idx` ON `files` (`project_id`);--> statement-breakpoint
CREATE TABLE `github_repos` (
	`project_id` integer PRIMARY KEY NOT NULL,
	`owner` text NOT NULL,
	`repo` text NOT NULL,
	`branch_override` text,
	`gh_id` integer,
	`name` text,
	`description` text,
	`html_url` text,
	`is_private` integer,
	`default_branch` text,
	`tracked_branch` text,
	`last_commit_sha` text,
	`last_commit_at` integer,
	`last_commit_message` text,
	`last_commit_author` text,
	`last_commit_url` text,
	`repo_etag` text,
	`commit_etag` text,
	`sync_status` text DEFAULT 'never' NOT NULL,
	`sync_error_kind` text,
	`last_sync_attempt_at` integer,
	`last_sync_success_at` integer,
	FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "github_sync_status_check" CHECK(sync_status IN ('never', 'ok', 'error'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `github_repos_owner_repo_idx` ON `github_repos` (`owner`,`repo`);--> statement-breakpoint
CREATE INDEX `github_sync_due_idx` ON `github_repos` (`last_sync_attempt_at`);--> statement-breakpoint
CREATE TABLE `incidents` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`project_id` integer NOT NULL,
	`started_at` integer NOT NULL,
	`confirmed_at` integer NOT NULL,
	`resolved_at` integer,
	`cause_kind` text NOT NULL,
	`cause_http_status` integer,
	`cause_detail` text,
	`last_error_kind` text,
	`failed_check_count` integer DEFAULT 0 NOT NULL,
	`closed_by_pause` integer DEFAULT false NOT NULL,
	FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `incidents_project_time_idx` ON `incidents` (`project_id`,`started_at`);--> statement-breakpoint
CREATE INDEX `incidents_open_idx` ON `incidents` (`resolved_at`);--> statement-breakpoint
CREATE UNIQUE INDEX `incidents_one_open_idx` ON `incidents` (`project_id`) WHERE resolved_at IS NULL;--> statement-breakpoint
CREATE TABLE `monitor_pauses` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`project_id` integer NOT NULL,
	`started_at` integer NOT NULL,
	`ended_at` integer,
	`reason` text NOT NULL,
	FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "monitor_pauses_reason_check" CHECK(reason IN ('manual', 'archived', 'url_changed'))
);
--> statement-breakpoint
CREATE INDEX `monitor_pauses_project_idx` ON `monitor_pauses` (`project_id`,`started_at`);--> statement-breakpoint
CREATE UNIQUE INDEX `monitor_pauses_one_open_idx` ON `monitor_pauses` (`project_id`) WHERE ended_at IS NULL;--> statement-breakpoint
CREATE TABLE `monitor_state` (
	`project_id` integer PRIMARY KEY NOT NULL,
	`status` text DEFAULT 'pending' NOT NULL,
	`consecutive_failures` integer DEFAULT 0 NOT NULL,
	`consecutive_slow` integer DEFAULT 0 NOT NULL,
	`first_failure_at` integer,
	`last_failure_kind` text,
	`next_check_at` integer,
	`last_check_at` integer,
	`last_response_ms` integer,
	`last_http_status` integer,
	`open_incident_id` integer,
	`status_changed_at` integer,
	FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`open_incident_id`) REFERENCES `incidents`(`id`) ON UPDATE no action ON DELETE set null,
	CONSTRAINT "monitor_status_check" CHECK(status IN ('pending', 'operational', 'degraded', 'down', 'paused'))
);
--> statement-breakpoint
CREATE INDEX `monitor_due_idx` ON `monitor_state` (`next_check_at`);--> statement-breakpoint
CREATE TABLE `notifications` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`incident_id` integer NOT NULL,
	`event` text NOT NULL,
	`status` text DEFAULT 'pending' NOT NULL,
	`attempts` integer DEFAULT 0 NOT NULL,
	`next_attempt_at` integer NOT NULL,
	`last_error` text,
	`sent_at` integer,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`incident_id`) REFERENCES `incidents`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "notifications_event_check" CHECK(event IN ('down', 'recovered')),
	CONSTRAINT "notifications_status_check" CHECK(status IN ('pending', 'sent', 'failed', 'cancelled', 'skipped'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `notifications_incident_event_idx` ON `notifications` (`incident_id`,`event`);--> statement-breakpoint
CREATE INDEX `notifications_due_idx` ON `notifications` (`status`,`next_attempt_at`);--> statement-breakpoint
CREATE TABLE `project_technologies` (
	`project_id` integer NOT NULL,
	`technology_id` integer NOT NULL,
	`position` integer DEFAULT 0 NOT NULL,
	PRIMARY KEY(`project_id`, `technology_id`),
	FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`technology_id`) REFERENCES `technologies`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `project_technologies_tech_idx` ON `project_technologies` (`technology_id`);--> statement-breakpoint
CREATE TABLE `projects` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`public_slug` text NOT NULL,
	`name_override` text,
	`description_override` text,
	`app_url` text,
	`stage` text DEFAULT 'development' NOT NULL,
	`is_public` integer DEFAULT false NOT NULL,
	`sort_order` integer DEFAULT 0 NOT NULL,
	`logo_mode` text DEFAULT 'auto' NOT NULL,
	`logo_upload_file_id` text,
	`logo_favicon_file_id` text,
	`monitoring_enabled` integer DEFAULT true NOT NULL,
	`check_interval_s` integer DEFAULT 60 NOT NULL,
	`timeout_ms` integer DEFAULT 10000 NOT NULL,
	`degraded_threshold_ms` integer DEFAULT 1500 NOT NULL,
	`failure_threshold` integer DEFAULT 2 NOT NULL,
	`show_logo` integer DEFAULT true NOT NULL,
	`show_name` integer DEFAULT true NOT NULL,
	`show_description` integer DEFAULT true NOT NULL,
	`show_app_url` integer DEFAULT true NOT NULL,
	`show_stack` integer DEFAULT true NOT NULL,
	`show_stage` integer DEFAULT true NOT NULL,
	`show_status` integer DEFAULT true NOT NULL,
	`show_uptime` integer DEFAULT false NOT NULL,
	`show_response_time` integer DEFAULT false NOT NULL,
	`show_last_commit_time` integer DEFAULT false NOT NULL,
	`show_last_commit_message` integer DEFAULT false NOT NULL,
	`show_repo_link` integer DEFAULT false NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`logo_upload_file_id`) REFERENCES `files`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`logo_favicon_file_id`) REFERENCES `files`(`id`) ON UPDATE no action ON DELETE set null,
	CONSTRAINT "projects_stage_check" CHECK(stage IN ('idea', 'development', 'mvp', 'beta', 'production', 'maintenance', 'archived')),
	CONSTRAINT "projects_logo_mode_check" CHECK(logo_mode IN ('auto', 'upload', 'favicon', 'initials'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `projects_public_slug_unique` ON `projects` (`public_slug`);--> statement-breakpoint
CREATE INDEX `projects_public_idx` ON `projects` (`is_public`,`stage`,`sort_order`);--> statement-breakpoint
CREATE TABLE `sessions` (
	`id_hash` text PRIMARY KEY NOT NULL,
	`user_id` integer NOT NULL,
	`csrf_token` text NOT NULL,
	`created_at` integer NOT NULL,
	`last_seen_at` integer NOT NULL,
	`idle_expires_at` integer NOT NULL,
	`absolute_expires_at` integer NOT NULL,
	`ip` text,
	`user_agent` text,
	FOREIGN KEY (`user_id`) REFERENCES `admin_users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `sessions_expiry_idx` ON `sessions` (`absolute_expires_at`);--> statement-breakpoint
CREATE TABLE `system_gaps` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`started_at` integer NOT NULL,
	`ended_at` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `system_gaps_time_idx` ON `system_gaps` (`started_at`);--> statement-breakpoint
CREATE TABLE `technologies` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`slug` text NOT NULL,
	`name` text NOT NULL,
	`icon_svg_path` text,
	`icon_hex` text,
	`is_custom` integer DEFAULT false NOT NULL,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `technologies_slug_unique` ON `technologies` (`slug`);