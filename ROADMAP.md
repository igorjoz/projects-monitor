# Personal Project Monitor — Implementation Roadmap

> **Status:** planning document. This file and [`DESIGN.md`](DESIGN.md) are the single source of truth for every implementation session. If code and this document disagree, fix one of them in the same change. Do not leave them inconsistent.
>
> **Conventions used below**
> - **MUST**, **MUST NOT**, **SHOULD** and **MAY** have their RFC 2119 meaning.
> - All timestamps are stored as UTC Unix epoch **milliseconds** (`INTEGER`). They are formatted only in the frontend.
> - "Admin" means the single administrator account. "Visitor" means any unauthenticated user.

---

## Table of contents

1. [Product vision and scope](#1-product-vision-and-scope)
2. [Application architecture and background processes](#2-application-architecture-and-background-processes)
3. [Directory structure](#3-directory-structure)
4. [Database model and indexes](#4-database-model-and-indexes)
5. [Public and private API specification](#5-public-and-private-api-specification)
6. [Authentication](#6-authentication)
7. [Data visibility control](#7-data-visibility-control)
8. [HTTP monitoring algorithm](#8-http-monitoring-algorithm)
9. [Incident management and notifications](#9-incident-management-and-notifications)
10. [GitHub integration](#10-github-integration)
11. [Project logo management](#11-project-logo-management)
12. [Data retention and aggregation](#12-data-retention-and-aggregation)
13. [Design system](#13-design-system)
14. [View and component architecture](#14-view-and-component-architecture)
15. [Testing strategy](#15-testing-strategy)
16. [Deployment and maintenance](#16-deployment-and-maintenance)
17. [Technical risks](#17-technical-risks)
18. [Roadmap: implementation stages](#18-roadmap-implementation-stages)
19. [Acceptance criteria per stage](#19-acceptance-criteria-per-stage)
20. [MVP definition of done](#20-mvp-definition-of-done)
21. [Proposed simplifications](#21-proposed-simplifications)
22. [Future ideas (out of MVP scope)](#22-future-ideas-out-of-mvp-scope)

---

## 1. Product vision and scope

### 1.1 Vision

**Personal Project Monitor** is a small, self-hosted web application at `https://monitor.igorjoz.com`. It is four things at once:

| Facet | What it means here |
|---|---|
| Personal project dashboard | One place listing all of Igor's software projects, their stage and stack. |
| Website uptime monitor | 60-second HTTP checks, response times, uptime history, incidents and email alerts. |
| GitHub activity dashboard | The last commit per project (time, message, author, link), synced from GitHub. |
| Living developer portfolio | A public, polished page showing selected projects with live status and activity. |

It is **not** a SaaS. There is one admin. Selected projects, and selected fields of those projects, are public without login.

**Priorities, in order:** correctness and privacy of data → reliability → simplicity → low resource usage → visual polish → feature breadth.

### 1.2 In scope (MVP)

- Project CRUD with archiving. A project may have a URL only, a repo only, or both.
- GitHub sync of repo metadata and the latest commit on a tracked branch, using a fine-grained PAT.
- HTTP(S) uptime monitoring every 60 s, with confirmation re-checks, incidents, and email alerts for down and recovered events.
- Response-time statistics and charts, with uptime for 24 h / 7 d / 30 d.
- Logos: auto favicon, manual upload, initials fallback.
- Technology stack tags with Simple Icons logos.
- Public dashboard with per-project, per-field visibility enforced on the backend.
- Admin dashboard, project details, editor with live public-card preview, incidents view, login.
- Single admin account: CLI-created, Argon2id, server-side SQLite sessions, CSRF protection, rate-limited login.
- SSRF-hardened outbound HTTP.
- Docker Compose deployment behind the host Caddy reverse proxy with automatic HTTPS (Let's Encrypt), backups, restore procedure, health check.
- Optional external heartbeat ping (dead-man's switch), off by default.

### 1.3 Out of scope (MVP)

AI features, auto-remediation, E2E/Playwright tests, server/infrastructure monitoring, deployment monitoring, deep repository analysis, payments, user registration, teams, microservices, mobile apps, multi-location monitoring, external auth providers, Redis, managed databases, Cloudflare Access, browser-based monitoring (Core Web Vitals, Lighthouse, page render time).

Ideas for later live in [§22](#22-future-ideas-out-of-mvp-scope). The architecture MUST NOT be extended in advance to accommodate them.

### 1.4 Core domain vocabulary

| Term | Definition |
|---|---|
| **Project** | The central entity. It has optional `appUrl` and optional GitHub repo. |
| **Stage** | Development lifecycle: `idea`, `development`, `mvp`, `beta`, `production`, `maintenance`, `archived`. Independent of availability. |
| **Monitoring status** | Availability state: `operational`, `degraded`, `down`, `pending`, `paused`, `not_monitored`. |
| **Check** | One HTTP probe result. |
| **Incident** | A confirmed period of `down`, from the first failed check to the first successful check. |
| **Visibility flags** | Per-field booleans that decide what a public project exposes. |

---

## 2. Application architecture and background processes

### 2.1 Technology stack

Versions are the expected major lines as of December 2026. In stage M0, run `npm view <pkg> version` for each package, pin exact versions in `package.json` (no `^`), and commit `package-lock.json`. If a newer major exists, use it only if all its peers in this table support it.

| Area | Choice | Notes |
|---|---|---|
| Runtime | **Node.js 24 LTS** (deployment target) | `"engines": { "node": ">=22.12" }`, so development also works on Node 22 LTS. The Docker image uses Node 24. |
| Language | **TypeScript 7** (native compiler), `strict: true` | ESM everywhere (`"type": "module"`). |
| Package manager | **npm** | Single package, no workspaces (user decision). |
| Backend | **Fastify 5** | With `@fastify/cookie`, `@fastify/static`, `@fastify/helmet`, `@fastify/rate-limit`, `@fastify/multipart`. |
| Validation | **Zod 4** | Shared schemas in `src/shared`. JSON Schema for Fastify response serialization is derived with `z.toJSONSchema()`. |
| Database | **SQLite (WAL)** via **better-sqlite3** | Synchronous, fast, and supports the online backup API. |
| ORM | **Drizzle ORM** + **drizzle-kit** | SQL migrations are generated into `drizzle/` and committed. |
| Scheduler | **node-cron 4** | In-process. See §2.3. |
| HTTP monitoring | **undici** `request` + `Agent` | A per-request `Agent` with a pinned DNS lookup (SSRF, §8.2). `undici.request` is used instead of global `fetch`, because `request` is guaranteed to be compatible with the installed `undici` Agent, and it gives direct access to status, headers and body. |
| GitHub | **@octokit/rest** | Fine-grained PAT. |
| Email | **Nodemailer** | Generic SMTP. |
| Passwords | **argon2** (node-argon2), Argon2id | |
| Images | **sharp** | Re-encodes logos to WebP (§11). |
| IP checks | **ipaddr.js** | Private/reserved range detection. |
| Frontend | **React 19** + **Vite 8** | SPA served by Fastify. Admin routes are lazy-loaded, so Recharts and the forms aren't in the public bundle. |
| Routing / data | **react-router** (v8, data router), **@tanstack/react-query** v5 | |
| Forms | Controlled components + server-side Zod field errors | `react-hook-form` was dropped in M3: the forms are small, and the server already returns per-field messages (`error.fields`). |
| Styling | **Tailwind CSS 4**, **shadcn/ui** (Tailwind v4 mode) | |
| Charts | **Recharts 3** | |
| Icons | **lucide-react**, **simple-icons** (server-side only, §11.5) | |
| Fonts | **@fontsource-variable/geist**, **@fontsource-variable/geist-mono** | Bundled by Vite and served from our origin. |
| Tests | **Vitest 5** (+ `@testing-library/react`, `jsdom`) | |
| Lint/format | **Biome** | One tool instead of ESLint + Prettier. |
| Dev runner | **tsx** | `tsx watch src/server/index.ts`. |
| Deployment | Docker + Docker Compose, host **Caddy** (automatic HTTPS via Let's Encrypt) | The VPS already runs Caddy for its other sites. |

**Deviations from the requested stack, with justification:**

1. **Custom session module instead of `@fastify/session`.** `@fastify/session` needs a custom SQLite store anyway. A ~100-line module on top of `@fastify/cookie` gives exactly what we need and nothing else: an opaque token, a SHA-256 hash in the DB, idle and absolute expiry, a CSRF token per session, and "revoke all". It is easier to audit. `@fastify/cookie` is still used.
2. **Additions not in the original list:** `undici`, `ipaddr.js`, `sharp`, `react-router`, `@tanstack/react-query`, `@fastify/{static,helmet,rate-limit,multipart}`, `better-sqlite3`, `tsx` and Biome. Each one is small and standard, and each replaces code we would otherwise write and secure ourselves.
3. **No relative-time library.** `Intl.RelativeTimeFormat` is enough.

### 2.2 Process model

```
                      ┌──────────────────────── VPS ─────────────────────────┐
 Internet ──443──►  Caddy (host) ──► 127.0.0.1:3200 ──► app container :3000 (1 Node process)
                      │                                   │
                      │                                   ├─ Fastify HTTP server
                      │                                   │    ├─ /api/public/*   (no auth)
                      │                                   │    ├─ /api/auth/*
                      │                                   │    ├─ /api/admin/*    (session + CSRF)
                      │                                   │    ├─ /api/logos/:id  (access-checked)
                      │                                   │    ├─ /healthz
                      │                                   │    └─ SPA static files (dist/web)
                      │                                   ├─ Job runner (node-cron)
                      │                                   │    ├─ monitor tick        every 15 s
                      │                                   │    ├─ notification outbox every 30 s
                      │                                   │    ├─ github sync         every 15 min
                      │                                   │    ├─ hourly rollup       at :02
                      │                                   │    ├─ retention           daily 03:15 UTC
                      │                                   │    └─ heartbeat ping      every 60 s (optional)
                      │                                   └─ better-sqlite3 → /data/monitor.db (WAL)
                      │                                         /data/uploads/logos/*
                      └───────────────────────────────────────────────────────┘
```

- **One process, one DB connection.** better-sqlite3 is synchronous, and every write goes through the same connection. There is no write contention between processes. Long work (HTTP calls, argon2, sharp, SMTP) is asynchronous and never holds a transaction.
- The HTTP server and jobs share the process. Jobs MUST NOT block the event loop for more than ~50 ms. Batch DB writes are wrapped in a single transaction per tick.

### 2.3 Job runner

`src/server/jobs/runner.ts` registers named jobs. Each job:

- has a **reentrancy guard**: an in-memory `running` flag. If the previous run hasn't finished, the new tick is skipped and logged at `debug`.
- catches all errors, logs them at `error` (sanitised), and never crashes the process.
- records `lastStartedAt`, `lastFinishedAt`, `lastError` in memory. These appear in `GET /api/admin/system`.
- can be disabled in tests (`JOBS_ENABLED=false`) and invoked directly (`runner.runNow('monitor')`).

| Job | Schedule | Work |
|---|---|---|
| `monitor` | `*/15 * * * * *` | Select due monitors (`next_check_at <= now`), run them through a **semaphore of 8** concurrent checks, persist results, update state, open/resolve incidents, enqueue notifications. Write `app_kv.last_tick_at`. |
| `outbox` | `*/30 * * * * *` | Send due notifications (§9.4). |
| `github` | `*/15 * * * *` | Sync every project with a repo, sequentially, with a small delay between projects (§10). |
| `rollup` | `2 * * * *` | Compute hourly rollups for completed hours that aren't rolled up yet (§12). |
| `retention` | `15 3 * * *` | Delete old raw data, run `PRAGMA incremental_vacuum` and `PRAGMA optimize`. Purge expired sessions. |
| `heartbeat` | `*/60 * * * * *` | If `HEARTBEAT_URL` is set and the last monitor tick is under 90 s old, `GET` it (timeout 5 s). Ignore failures, log a warning. |

**Why a 15 s tick with a 60 s check interval:** each monitor has its own `next_check_at`. The tick finds what's due. This allows confirmation re-checks after 20 s (§8.5), staggered start-up, and manual checks, with one simple mechanism.

### 2.4 Startup sequence

1. Load and validate env (`src/server/config.ts`, Zod). On an invalid config, exit with code 1 and a clear message. Never print secret values.
2. Open the DB and apply pragmas: `journal_mode=WAL`, `synchronous=NORMAL`, `foreign_keys=ON`, `busy_timeout=5000`, `temp_store=MEMORY`. If the DB file is new, set `auto_vacuum=INCREMENTAL` **before** running the first migration.
3. Run Drizzle migrations (`migrate()` from `drizzle-orm/better-sqlite3/migrator`).
4. **Detect a system gap:** read `app_kv.last_tick_at`. If `now - last_tick_at > 120 s`, insert `system_gaps(started_at = last_tick_at, ended_at = now)`. The monitor was offline during that window. See §12.4.
5. **Recover monitor state:** for every enabled monitor, set `next_check_at = now + random(0..30 s)`. The jitter spreads checks after a restart. Unconfirmed failure counters persist in `monitor_state`, so a confirmation continues where it left off.
6. Open incidents stay open. They are resolved by the next successful check.
7. Pending notifications are picked up by the outbox job automatically.
8. Register jobs and start listening.

**Graceful shutdown** (`SIGTERM`/`SIGINT`): stop scheduling new ticks, wait up to 10 s for running jobs, close Fastify, close the DB (this checkpoints the WAL).

### 2.5 Configuration (environment variables)

All variables are validated by Zod at startup. Secrets MUST NOT be logged.

| Variable | Required | Default | Description |
|---|---|---|---|
| `NODE_ENV` | no | `production` | `development` / `test` / `production` |
| `PORT` | no | `3000` | |
| `HOST` | no | `0.0.0.0` | In the container. Compose publishes on `127.0.0.1` only. |
| `APP_ORIGIN` | **yes** | – | e.g. `https://monitor.igorjoz.com`. Used for Origin/CSRF checks and links in emails. |
| `DATA_DIR` | no | `/data` | Contains `monitor.db`, `uploads/`, `backups/`. |
| `TRUST_PROXY` | no | `127.0.0.1` | Passed to Fastify `trustProxy` (comma-separated IPs/CIDRs). Only the proxy's address as the app sees it: in production `127.0.0.1,192.168.200.1`, the compose network gateway (§16.4). |
| `SESSION_IDLE_DAYS` | no | `7` | |
| `SESSION_ABSOLUTE_DAYS` | no | `30` | |
| `GITHUB_TOKEN` | no | – | Fine-grained PAT. If unset, GitHub features show "Not configured". |
| `GITHUB_SYNC_CRON` | no | `*/15 * * * *` | |
| `SMTP_HOST` | no | – | If unset, notifications are recorded as `skipped` (not configured). |
| `SMTP_PORT` | no | `587` | |
| `SMTP_SECURE` | no | `false` | `true` for implicit TLS (465). |
| `SMTP_USER` / `SMTP_PASS` | no | – | |
| `MAIL_FROM` | if SMTP | – | e.g. `"Project Monitor <monitor@igorjoz.com>"` |
| `ALERT_TO` | if SMTP | – | Comma-separated recipients. |
| `HEARTBEAT_URL` | no | – | External dead-man's-switch URL (e.g. a healthchecks.io check). |
| `MONITOR_CONCURRENCY` | no | `8` | |
| `ALLOW_PRIVATE_TARGETS` | no | `false` | **Dev/test only.** Allows localhost targets. Startup MUST refuse `true` when `NODE_ENV=production`. |
| `JOBS_ENABLED` | no | `true` | `false` runs the API without background jobs (tests, a second dev instance). |
| `LOG_LEVEL` | no | `info` | |
| `GIT_SHA` | no | `dev` | Shown as the version on the System page. Set by the Docker build. |

---

## 3. Directory structure

Single package (user decision). The server, web and shared code live under `src/`.

```
projects-monitor/
├─ ROADMAP.md                     # this file
├─ DESIGN.md                      # visual specification
├─ AGENTS.md                      # short rules for coding agents (created in M0)
├─ README.md                      # setup & ops quick-start (expanded in M12)
├─ LICENSE
├─ package.json                   # one package; scripts below
├─ package-lock.json
├─ tsconfig.json                  # base (strict, ESM, paths @shared/*)
├─ tsconfig.server.json           # server + shared → dist/server
├─ tsconfig.web.json              # web + shared (noEmit; Vite builds)
├─ vite.config.ts                 # root: src/web, outDir: dist/web, dev proxy /api → :3000
├─ vitest.config.ts               # projects: server (node), web (jsdom)
├─ biome.json
├─ drizzle.config.ts
├─ components.json                # shadcn/ui config
├─ .env.example
├─ Dockerfile
├─ docker-compose.yml
├─ .dockerignore
├─ drizzle/                       # generated SQL migrations (committed)
├─ deploy/
│  ├─ caddy/monitor.igorjoz.com.caddy
│  ├─ backup.sh                   # host cron wrapper
│  └─ RESTORE.md                  # restore procedure
├─ scripts/dev.mjs                # runs dev:server + dev:web together
├─ data/                          # local dev data dir (gitignored)
└─ src/
   ├─ shared/                     # imported by both server and web; no Node/DOM APIs
   │  ├─ constants.ts             # STAGES, MONITOR_STATUSES, ERROR_KINDS, RANGES, VISIBILITY_FIELDS
   │  ├─ schemas/
   │  │  ├─ project.ts            # admin input/output schemas
   │  │  ├─ public.ts             # PUBLIC DTO schemas (strict allow-lists)
   │  │  ├─ monitoring.ts         # check, uptime, series, incident DTOs
   │  │  ├─ github.ts
   │  │  └─ auth.ts
   │  └─ types.ts                 # z.infer exports
   ├─ server/
   │  ├─ index.ts                 # entry: config → db → migrate → app → jobs → listen
   │  ├─ app.ts                   # buildApp(deps) – used by tests via inject()
   │  ├─ config.ts                # env schema
   │  ├─ cli.ts                   # admin:create, admin:reset-password, sessions:revoke, backup, db:check
   │  ├─ logger.ts                # pino options + redaction
   │  ├─ db/
   │  │  ├─ client.ts             # open db, pragmas
   │  │  ├─ schema.ts             # Drizzle tables (single file)
   │  │  └─ migrate.ts
   │  ├─ auth/
   │  │  ├─ password.ts           # argon2id hash/verify, dummy hash
   │  │  ├─ sessions.ts           # create/validate/touch/revoke
   │  │  ├─ csrf.ts               # token check + Origin check
   │  │  ├─ plugin.ts             # request.admin decoration, requireAdmin preHandler
   │  │  └─ routes.ts             # /api/auth/*
   │  ├─ jobs/
   │  │  └─ runner.ts
   │  ├─ lib/
   │  │  ├─ safe-fetch.ts         # SSRF-safe fetch (DNS pin, redirects, limits)
   │  │  ├─ ip-guard.ts           # isPublicAddress()
   │  │  ├─ semaphore.ts
   │  │  ├─ errors.ts             # AppError, error codes, sanitised serializer
   │  │  └─ time.ts               # now(), floorToHour(), range helpers
   │  └─ modules/
   │     ├─ projects/             # routes.admin.ts, routes.public.ts, service.ts, repo.ts, public-dto.ts
   │     ├─ technologies/         # routes.ts, service.ts, catalog.ts (seed list), simple-icons.ts
   │     ├─ monitoring/           # checker.ts, classify.ts, state-machine.ts, scheduler.ts, stats.ts, rollup.ts
   │     ├─ incidents/            # service.ts, routes.ts
   │     ├─ notifications/        # outbox.ts, mailer.ts, templates.ts
   │     ├─ github/               # client.ts, sync.ts, routes.ts
   │     ├─ logos/                # storage.ts, favicon.ts, image.ts, routes.ts
   │     └─ system/               # health.ts, heartbeat.ts, retention.ts, system-gaps.ts, routes.ts
   └─ web/
      ├─ index.html
      ├─ main.tsx                 # providers: QueryClient, Router, Theme
      ├─ routes.tsx               # route table (§14.1)
      ├─ styles/globals.css       # Tailwind 4 @theme tokens (DESIGN.md §3)
      ├─ lib/
      │  ├─ api.ts                # fetch wrapper: credentials, CSRF header, error mapping
      │  ├─ query-keys.ts
      │  ├─ relative-time.ts
      │  ├─ format.ts             # ms, %, durations, dates
      │  └─ theme.ts
      ├─ components/
      │  ├─ ui/                   # shadcn/ui generated primitives
      │  ├─ project-card/         # PublicProjectCard, AdminProjectCard
      │  ├─ status/               # StatusBadge, StatusDot
      │  ├─ charts/               # UptimeBar, ResponseTimeChart
      │  ├─ logo-avatar.tsx
      │  ├─ tech-badge.tsx
      │  ├─ stage-badge.tsx
      │  ├─ stat-card.tsx
      │  ├─ relative-time.tsx
      │  ├─ stale-notice.tsx
      │  └─ layout/               # PublicLayout, AdminLayout, ThemeToggle, Footer
      └─ features/
         ├─ public/               # PublicDashboardPage, PublicProjectPage
         ├─ auth/                 # LoginPage, useSession
         └─ admin/                # DashboardPage, ProjectDetailsPage, ProjectEditorPage,
                                  # IncidentsPage, TechnologiesPage, SystemPage
```

**As built (M0–M7), differences from the tree above:**

- `src/shared/types.ts` holds hand-written admin DTO interfaces. The Zod schemas in `src/shared/schemas/` cover inputs only (`auth.ts`, `project.ts`, `common.ts`). `schemas/public.ts` arrives in M10, together with the strict public response schemas.
- Shared helpers live in `src/shared/`: `format.ts` (durations, ms, %), `url.ts` (URL normalisation, GitHub repo parsing, slugify) and `theme-init.ts` (the pre-paint theme script, and the source of the CSP hash). There is no `web/lib/format.ts`.
- `classify.ts` is in `server/lib/`, next to `safe-fetch.ts`. The scheduler lives in `monitoring/service.ts` (`MonitorService.tick`). `monitoring/intervals.ts` and `stats-repo.ts` hold the uptime interval math and its DB loaders.
- Web: `lib/query.ts` (QueryClient + query keys), `lib/theme.tsx`, `lib/use-now.ts` (a shared 15 s ticker). The admin project card is in `features/admin/project-card.tsx`. The public card is added in M10.
- **No `components.json`.** The `components/ui/*` primitives are written in the shadcn/ui style (Radix via the `radix-ui` package, `cva`, `tailwind-merge`) rather than generated by the shadcn CLI. This avoids the CLI's network fetches and keeps each file reviewed.
- `/admin/design` renders every design token in both themes (M0 acceptance).

**npm scripts (contract):**

| Script | Command |
|---|---|
| `dev:server` | `tsx watch src/server/index.ts` |
| `dev:web` | `vite` (proxies `/api` and `/healthz` to `:$PORT`, default `3000`) |
| `dev` | runs both in parallel via a tiny `scripts/dev.mjs` (two child processes). No extra dependency. |
| `build` | `vite build && tsc -p tsconfig.server.json` |
| `start` | `node dist/server/index.js` |
| `typecheck` | `tsc -p tsconfig.server.json --noEmit && tsc -p tsconfig.web.json --noEmit && tsc -p tsconfig.json --noEmit` (the last one includes tests) |
| `lint` | `biome check .` |
| `test` | `vitest run` |
| `db:generate` | `drizzle-kit generate` |
| `cli` | `node dist/server/cli.js` (dev: `tsx src/server/cli.ts`) |

Import aliases: `@shared/*` → `src/shared/*`, `@/*` → `src/web/*` (web only). Server code MUST NOT import from `src/web`. Web code MUST NOT import from `src/server`.

---

## 4. Database model and indexes

Drizzle schema lives in `src/server/db/schema.ts`. Conventions:

- Primary keys: `INTEGER PRIMARY KEY` (autoincrement rowid) unless stated otherwise.
- Times: `INTEGER` ms UTC. Booleans: `INTEGER` 0/1 (Drizzle `mode: 'boolean'`).
- Enums: `TEXT` with a `CHECK` constraint, matching `src/shared/constants.ts`.
- Foreign keys `ON DELETE CASCADE` from child to `projects`, unless stated otherwise.

### 4.1 `admin_users`

| Column | Type | Notes |
|---|---|---|
| id | int PK | |
| username | text UNIQUE NOT NULL | lowercase |
| password_hash | text NOT NULL | Argon2id PHC string |
| password_changed_at | int NOT NULL | |
| created_at | int NOT NULL | |

The schema supports one row. The CLI refuses to create a second admin.

### 4.2 `sessions`

| Column | Type | Notes |
|---|---|---|
| id_hash | text PK | `sha256(token)` hex. The raw token is never stored. |
| user_id | int FK → admin_users ON DELETE CASCADE | |
| csrf_token | text NOT NULL | 32 random bytes, base64url |
| created_at | int NOT NULL | |
| last_seen_at | int NOT NULL | updated at most once per 5 min |
| idle_expires_at | int NOT NULL | `last_seen_at + idle` |
| absolute_expires_at | int NOT NULL | `created_at + absolute` |
| ip | text | informational |
| user_agent | text | truncated to 200 chars |

Index: `sessions_expiry_idx (absolute_expires_at)`.

### 4.3 `projects`

| Column | Type | Default | Notes |
|---|---|---|---|
| id | int PK | | Internal. **Never exposed publicly.** |
| public_slug | text UNIQUE NOT NULL | | URL-safe, e.g. `globemory`. Generated from the display name and editable. Public routes use this. |
| name_override | text | null | Manual name. Display name = `name_override ?? github_repos.name ?? '(unnamed)'`. |
| description_override | text | null | Manual description. Display = `description_override ?? github_repos.description`. |
| app_url | text | null | Normalised absolute http(s) URL. |
| stage | text CHECK | `'development'` | one of STAGES |
| is_public | bool | **false** | |
| sort_order | int | 0 | Manual ordering on the public page. |
| logo_mode | text CHECK | `'auto'` | `auto` (upload → favicon → initials), `upload`, `favicon`, `initials` |
| logo_upload_file_id | text FK → files ON DELETE SET NULL | null | |
| logo_favicon_file_id | text FK → files ON DELETE SET NULL | null | |
| monitoring_enabled | bool | true | Only meaningful when `app_url` is set. |
| check_interval_s | int | 60 | allowed 30–3600 |
| timeout_ms | int | 10000 | allowed 1000–30000 |
| degraded_threshold_ms | int | 1500 | |
| failure_threshold | int | 2 | Consecutive failures to confirm down (1–5). |
| show_logo | bool | true | |
| show_name | bool | true | |
| show_description | bool | true | |
| show_app_url | bool | true | |
| show_stack | bool | true | |
| show_stage | bool | true | |
| show_status | bool | true | |
| show_uptime | bool | false | |
| show_response_time | bool | false | |
| show_last_commit_time | bool | false | |
| show_last_commit_message | bool | false | |
| show_repo_link | bool | false | Ignored (forced false) if the repo is private. |
| created_at | int NOT NULL | | |
| updated_at | int NOT NULL | | |

The `show_*` flags only take effect when `is_public = true`. The defaults are conservative. Status, stage and stack are on because they make the portfolio useful and leak nothing sensitive. Stats and GitHub-derived data must be opted into.

Indexes: `projects_public_idx (is_public, stage, sort_order)`.

### 4.4 `github_repos` (0..1 per project)

| Column | Type | Notes |
|---|---|---|
| project_id | int PK FK → projects | |
| owner | text NOT NULL | |
| repo | text NOT NULL | |
| branch_override | text | null → use default branch |
| gh_id | int | GitHub numeric repo id (survives renames) |
| name | text | fetched |
| description | text | fetched |
| html_url | text | fetched |
| is_private | bool | fetched. **null until the first successful sync → treated as private.** |
| default_branch | text | fetched |
| tracked_branch | text | the effective branch used for the last sync |
| last_commit_sha | text | |
| last_commit_at | int | committer date (ms) |
| last_commit_message | text | first line, max 300 chars |
| last_commit_author | text | author name or login |
| last_commit_url | text | |
| repo_etag | text | for conditional requests |
| commit_etag | text | |
| sync_status | text CHECK | `never`, `ok`, `error` |
| sync_error_kind | text | `auth`, `not_found`, `empty`, `branch_missing`, `rate_limited`, `network`, `unknown` |
| last_sync_attempt_at | int | |
| last_sync_success_at | int | |

Unique: `(owner, repo)`. Index: `github_sync_due_idx (last_sync_attempt_at)`.

### 4.5 `monitor_state` (1 per project that has `app_url`)

| Column | Type | Notes |
|---|---|---|
| project_id | int PK FK → projects | |
| status | text CHECK | `pending`, `operational`, `degraded`, `down`, `paused` |
| consecutive_failures | int | 0 |
| consecutive_slow | int | 0 |
| first_failure_at | int | Timestamp of the first failure in the current streak |
| last_failure_kind | text | |
| next_check_at | int | |
| last_check_at | int | |
| last_response_ms | int | |
| last_http_status | int | |
| open_incident_id | int FK → incidents ON DELETE SET NULL | |
| status_changed_at | int | |

`not_monitored` is **derived** (`app_url IS NULL`) and never stored. `paused` is stored when `monitoring_enabled = false` or the stage is `archived`.

Index: `monitor_due_idx (next_check_at)`.

### 4.6 `checks` (raw measurements, kept 30 days)

| Column | Type | Notes |
|---|---|---|
| id | int PK | |
| project_id | int NOT NULL FK | |
| checked_at | int NOT NULL | Request start time |
| outcome | text CHECK | `up`, `slow`, `fail` (`slow` = success above the degraded threshold) |
| http_status | int | null on network errors |
| response_ms | int | null when no response headers arrived |
| error_kind | text | one of ERROR_KINDS, null on success |
| error_detail | text | Sanitised, at most 200 chars. No headers, no bodies. |
| is_confirmation | bool | true if this was a fast re-check |
| is_manual | bool | |

Indexes: `checks_project_time_idx (project_id, checked_at)`, `checks_time_idx (checked_at)` (for retention).

### 4.7 `check_rollups_hourly` (kept 400 days)

| Column | Type | Notes |
|---|---|---|
| project_id | int FK | |
| hour_start | int | ms, floored to the UTC hour |
| covered_ms | int | monitored time with data (§12.2) |
| down_ms | int | overlap with confirmed incidents |
| degraded_ms | int | time covered by `slow` checks while not down |
| paused_ms | int | |
| gap_ms | int | overlap with `system_gaps` (needed for the "Monitor offline" segment state from rollups) |
| check_count | int | |
| fail_count | int | |
| rt_count | int | number of response-time samples |
| rt_sum_ms | int | for averages across hours |
| rt_min_ms | int | |
| rt_max_ms | int | |
| rt_p95_ms | int | within the hour |

PK: `(project_id, hour_start)`.

### 4.8 `incidents` (kept forever)

| Column | Type | Notes |
|---|---|---|
| id | int PK | |
| project_id | int FK | |
| started_at | int NOT NULL | Time of the **first** failed check in the streak |
| confirmed_at | int NOT NULL | Time of the check that reached `failure_threshold` |
| resolved_at | int | null while active |
| cause_kind | text NOT NULL | error kind of the confirming check |
| cause_http_status | int | |
| cause_detail | text | sanitised |
| last_error_kind | text | updated during the incident |
| failed_check_count | int | |
| closed_by_pause | bool | true when the incident was closed by pause, archive or URL change rather than by a successful check (no recovery email) |

Indexes: `incidents_project_time_idx (project_id, started_at DESC)`, a partial unique index `incidents_one_open_idx ON incidents(project_id) WHERE resolved_at IS NULL`, and `incidents_open_idx (resolved_at)`.

### 4.9 `notifications` (outbox, kept 90 days)

| Column | Type | Notes |
|---|---|---|
| id | int PK | |
| incident_id | int FK → incidents ON DELETE CASCADE | |
| event | text CHECK | `down`, `recovered` |
| status | text CHECK | `pending`, `sent`, `failed`, `cancelled`, `skipped` |
| attempts | int | 0 |
| next_attempt_at | int | |
| last_error | text | sanitised, at most 300 chars |
| sent_at | int | |
| created_at | int | |

Unique: `(incident_id, event)`. **This is the idempotency guarantee against duplicate alerts.** Index: `notifications_due_idx (status, next_attempt_at)`.

### 4.10 `monitor_pauses`

| Column | Type | Notes |
|---|---|---|
| id | int PK | |
| project_id | int FK | |
| started_at | int NOT NULL | |
| ended_at | int | null while paused |
| reason | text CHECK | `manual`, `archived`, `url_changed` |

Index: `(project_id, started_at)`. Partial unique on `project_id WHERE ended_at IS NULL`.

### 4.11 `system_gaps`

| Column | Type | Notes |
|---|---|---|
| id | int PK | |
| started_at | int NOT NULL | |
| ended_at | int NOT NULL | |

### 4.12 `technologies` and `project_technologies`

`technologies`:

| Column | Type | Notes |
|---|---|---|
| id | int PK | |
| slug | text UNIQUE NOT NULL | e.g. `react`, `postgresql` |
| name | text NOT NULL | display name |
| icon_svg_path | text | Simple Icons `path` (SVG `d`). null for custom technologies without an icon. |
| icon_hex | text | brand color, e.g. `61DAFB` |
| is_custom | bool | |
| created_at | int | |

`project_technologies`: `(project_id FK, technology_id FK ON DELETE CASCADE, position int)`, with PK `(project_id, technology_id)`.

A seed migration inserts a curated catalog: Laravel, PHP, React, TypeScript, JavaScript, Python, Django, FastAPI, Node.js, Fastify, Express, Next.js, Vite, Tailwind CSS, PostgreSQL, MySQL, SQLite, Redis, Docker, Nginx, Vue.js, Svelte, Go, Rust, Kotlin, Swift, Flutter, Java, C#, .NET, AWS, Linux, GitHub Actions, OpenAI, Three.js. Run it as a seed step in `migrate.ts`, idempotent with `INSERT OR IGNORE`.

### 4.13 `files`

| Column | Type | Notes |
|---|---|---|
| id | text PK | UUID v4 (random, unguessable) |
| project_id | int FK ON DELETE CASCADE | |
| kind | text CHECK | `logo_upload`, `logo_favicon` |
| mime | text | `image/webp` or `image/x-icon` |
| size_bytes | int | |
| sha256 | text | used as the cache-busting version |
| width / height | int | |
| created_at | int | |

The file on disk is `DATA_DIR/uploads/logos/<id>.<ext>`. Deleting a row also deletes the file, in a service function (`LogoService`); deleting a project removes its files from disk right after the cascade. Orphan cleanup runs in the retention job.

### 4.14 `app_kv`

`key text PK, value text, updated_at int`. Keys: `last_tick_at`, `github_token_expires_at`, `github_rate_limit_reset_at`, `github_last_auth_error_at`, `schema_seed_version`.

---

## 5. Public and private API specification

### 5.1 General rules

- Base path `/api`. JSON only, UTF-8. Times are ms integers in responses too. The frontend formats them.
- Input is validated with Zod (`body`, `params`, `querystring`). An invalid request returns `400 { error: { code: 'validation_error', message, fields? } }`.
- Output: every route declares a **response schema**. Fastify's serializer (fast-json-stringify) **drops properties not in the schema**. This is the second line of defence for public routes. The first is the allow-list DTO builder (§7).
- Error envelope: `{ "error": { "code": string, "message": string } }`. In production, `5xx` errors always return `{ code: 'internal_error', message: 'Something went wrong.' }`. Details go only to the logs (sanitised).
- Public `404` is identical for "does not exist" and "is private": `{ code: 'not_found', message: 'Not found.' }`.
- Pagination (incidents, checks): cursor-based, `?cursor=<opaque>&limit=<1..100>`. The response is `{ items, nextCursor }`.
- Ranges: `range ∈ {'24h','7d','30d'}`.
- Caching:
  - Public `GET` responses: `Cache-Control: public, max-age=30`.
  - Admin responses: `Cache-Control: no-store`.
  - Any request carrying a valid session cookie MUST still get the same public response. Public routes never vary on auth.

### 5.2 Public endpoints (no auth)

| Method & path | Response | Notes |
|---|---|---|
| `GET /api/public/projects` | `{ items: PublicProjectCard[] }` | Public projects, ordered by `sort_order, display name`. Archived projects are included (stage `archived`). |
| `GET /api/public/projects/:slug` | `PublicProjectDetail` | 404 if missing or private. |
| `GET /api/public/projects/:slug/uptime?range=` | `PublicUptime` | 404 if not public **or** `show_uptime=false` **or** no URL. |
| `GET /api/public/projects/:slug/response-times?range=` | `PublicResponseSeries` | 404 if not public, `show_response_time=false`, or no URL. |
| `GET /api/public/stats` | `PublicStats` | Aggregates **only public projects** and only fields they expose (§7.5). |
| `GET /api/public/technologies` | `{ items: PublicTechnology[] }` | Technologies used by at least one public project with `show_stack`, for the filter. |
| `GET /api/logos/:fileId?v=<sha>` | image bytes | Access check, §11.6. |
| `GET /healthz` | `{ status: 'ok' | 'degraded', db: bool, lastTickAgeS: number }` | 200 or 503. Carries no project data. |

**Public DTOs** (defined in `src/shared/schemas/public.ts`, all `z.object({...}).strict()`). Every optional field is **omitted** (not `null`) when hidden. A hidden field and a missing value look the same.

```ts
PublicProjectCard = {
  slug: string
  name?: string                 // show_name
  description?: string          // show_description
  logo?: { url?: string; initials?: string }      // show_logo; exactly one key. Initials only when the name is shown
  appUrl?: string               // show_app_url
  stage?: Stage                 // show_stage
  technologies?: { slug: string; name: string; iconPath?: string; hex?: string }[]  // show_stack
  status?: 'operational'|'degraded'|'down'|'pending'|'paused'|'not_monitored'      // show_status
  uptime30d?: number | null     // show_uptime; null = no data
  uptimeDays?: PublicBarState[] // show_uptime; 30 daily states, oldest first (mini bar on cards)
  lastResponseMs?: number|null  // show_response_time
  lastCommitAt?: number         // show_last_commit_time
  lastCommitMessage?: string    // show_last_commit_message (+ private-repo rule §7.3)
  repoUrl?: string              // show_repo_link && repo is public
}
PublicProjectDetail = PublicProjectCard & {
  uptime?: { '24h': number|null; '7d': number|null; '30d': number|null }  // show_uptime
  responseStats24h?: { avgMs: number|null; minMs: number|null; maxMs: number|null } // show_response_time
}
PublicUptime = { range; percent: number|null; coverage: number; segments: { start: number; end: number; state: PublicBarState }[] }
// PublicBarState = SegmentState | 'before' (no-data segment that ends before the first check, resolved on the server)
PublicResponseSeries = { range; points: { t: number; avgMs: number|null }[] }  // bucketed only; no raw checks, no threshold
PublicStats = { projectCount: number; byStage: Partial<Record<Stage, number>>;
                technologyCount: number;
                statusCounts?: { operational: number; degraded: number; down: number } // only over projects with show_status
                lastCommitAt?: number }                                                // max over projects with show_last_commit_time
```

Implementation notes (M10):
- `logo` is one strict object rather than a union: with `anyOf`, fast-json-stringify answers 500 on an unexpected key instead of dropping it.
- Response schemas are generated from the Zod schemas (`responseSchema()` → JSON Schema draft-07, `additionalProperties: false`), so the serializer drops anything the builder might add (tested).
- Monitoring fields (`status` aside) are omitted for projects without an app URL. `status` is then `not_monitored`.
- Stage and technology filters run in the browser over `GET /api/public/projects`; a hidden stage or stack never matches a filter.
- Public 404s keep `Cache-Control: no-store`; only 200s get `public, max-age=30`.

When the name is hidden, `name` is omitted and the frontend shows "Unnamed project". When `show_name` is false the logo falls back to a neutral glyph, not initials, because initials would leak the name. The public uptime response never includes incident causes, HTTP codes or error details.

### 5.3 Auth endpoints

| Method & path | Body | Response | Notes |
|---|---|---|---|
| `POST /api/auth/login` | `{ username, password }` | `200 { user: { username }, csrfToken }` + `Set-Cookie` | Origin check. Rate limited (§6.4). On failure: `401 { code: 'invalid_credentials' }` with a generic message. |
| `POST /api/auth/logout` | – | `204` | Requires session + CSRF. Deletes the session row and clears the cookie. |
| `GET /api/auth/session` | – | `200 { authenticated: true, user, csrfToken }` or `200 { authenticated: false }` | Never 401. Used to bootstrap the SPA. |
| `POST /api/auth/password` | `{ currentPassword, newPassword }` | `204` | Requires session + CSRF. Revokes **all other** sessions. Minimum 12 characters. |

### 5.4 Admin endpoints (`/api/admin/*`)

Every route requires a valid session (`401 { code: 'unauthenticated' }` otherwise). Every non-GET route requires CSRF (`403 { code: 'csrf_failed' }`). Admin DTOs use internal `id`s.

**Overview & system**

| Method & path | Purpose |
|---|---|
| `GET /api/admin/overview` | Counts by status, active incidents (list), last 5 commits across projects, monitor freshness (`lastTickAt`), GitHub token status (`{ configured, tokenExpiresAt, lastAuthErrorAt }`, read from `app_kv`, so no GitHub request), SMTP configured flag. |
| `GET /api/admin/system` | Jobs (`lastStartedAt`, `lastFinishedAt`, `lastError`), DB size, WAL size, row counts, `system_gaps` (last 10), heartbeat configured, app version (git SHA baked at build), and `monitor: { lastTickAt, tickLagMs, checksPerMinute, inFlight }`. **Tick lag** is how overdue the most overdue active check is (`now − min(next_check_at)` over unpaused, monitored projects, floored at 0; `null` with nothing monitored). **Checks per minute** is averaged over the last 10 minutes. |

**Projects**

| Method & path | Purpose |
|---|---|
| `GET /api/admin/projects?q=&stage=&status=&tech=&visibility=&sort=&includeArchived=` | List with full admin card data (including `uptime7d` and `uptime30d`). Filtering and sorting are done server-side. `q` matches name, slug, app URL and `owner/repo`. `stage`, `status` and `visibility` (`public`/`private`) take comma-separated values, OR-ed. `tech` takes comma-separated technology slugs, and a project must use **all** of them. `sort` is `name` (A→Z), `status` (worst first: down, degraded, pending, operational, paused, not monitored), `lastCommit` (newest first), `uptime30d` (lowest first) or `created` (newest first); unknown values are nulls-last and ties fall back to the name. Without `sort`, the stored order is kept. Archived projects are hidden unless `includeArchived=true` or a `stage` filter is given. Unknown enum values answer `400`. |
| `POST /api/admin/projects` | Create. Body: `{ nameOverride?, descriptionOverride?, appUrl?, github?: { owner, repo, branchOverride? }, stage?, technologyIds?, publicSlug? }`. A URL **or** a repo **or** a name is required. Triggers an immediate GitHub sync and favicon fetch (async). Returns `201 AdminProjectDetail`. |
| `GET /api/admin/projects/:id` | `AdminProjectDetail`: all fields, fetched vs. override values, monitor state, GitHub sync state, visibility flags. |
| `PATCH /api/admin/projects/:id` | Partial update of basic fields, monitoring config and stage. `nameOverride: null` / `descriptionOverride: null` **restores the GitHub value**. Changing `appUrl` closes any open incident (resolved with `cause` unchanged and a note), resets `monitor_state`, and schedules a check. Setting stage `archived` pauses monitoring; leaving `archived` resumes it. |
| `DELETE /api/admin/projects/:id` | Hard delete, cascading to checks, rollups, incidents, notifications and files on disk. The UI confirms by asking for the project name to be typed. |
| `PUT /api/admin/projects/:id/github` | Set or replace the repo `{ owner, repo, branchOverride? }`. Clears fetched data and runs a sync. `DELETE` on the same path unlinks the repo. |
| `PUT /api/admin/projects/:id/technologies` | `{ technologyIds: number[] }` (ordered). |
| `PUT /api/admin/projects/:id/visibility` | `{ isPublic?, showLogo?, … }` (camelCase, any subset; the editor sends only changed keys). Returns the new public preview. `showRepoLink: true` is rejected (`400`, field `showRepoLink`) unless the repository is confirmed public (§7.3). |
| `GET /api/admin/projects/:id/public-preview` | `{ card: PublicProjectCard \| null, detail: PublicProjectDetail \| null, warnings: string[] }`. Built with the **same** function as the public API (§7.2). `null` when the project is private, with the warning "This project is private." |
| `POST /api/admin/projects/:id/public-preview` | Body: candidate (unsaved) `{ isPublic?, show*?, nameOverride?, descriptionOverride? }` (strict). Same response as above, computed from a merged in-memory copy. Persists nothing (§7.2). Warnings: private project; private-repo name/description used as the public fallback; private-repo commit message; hidden name ("Unnamed project"). |
| `POST /api/admin/projects/:id/check` | Runs a check now and returns the `Check` result plus the new state. Throttled to one per 10 s per project (`429 { code: 'too_many_requests' }`). |
| `POST /api/admin/projects/:id/sync` | Runs a GitHub sync now and returns the sync state. Throttled to one per 10 s. |
| `POST /api/admin/projects/:id/monitoring/pause` · `/resume` | Pause or resume (§8.7). |
| `GET /api/admin/projects/:id/checks?cursor=&limit=&outcome=` | Raw checks, newest first (30 days max). |
| `GET /api/admin/projects/:id/uptime?range=` | Like the public version plus `downMs`, `coveredMs`, `pausedMs`, `gapMs`. |
| `GET /api/admin/projects/:id/response-times?range=` | Bucketed `{ t, avgMs, minMs, maxMs, p95Ms, failCount }` plus `thresholdMs`, and summary `{ lastMs, avgMs, minMs, maxMs }`. |
| `POST /api/admin/projects/:id/logo` | `multipart/form-data`, field `file` (§11). Returns `AdminProjectDetail`. Errors: `415 unsupported_image`, `413 file_too_large`, `400 invalid_image`. If `logo_mode` is `initials` or `favicon`, it switches to `upload`, so the new image is visible. |
| `POST /api/admin/projects/:id/logo/favicon` | Re-fetch the favicon now and wait for the result. Throttled to one per 10 s (`429`). `409` without an app URL; `422 favicon_not_found` when nothing usable was found (the previous favicon is kept). |
| `DELETE /api/admin/projects/:id/logo` | Remove the uploaded logo. `logo_mode` `upload` falls back to `auto`. |
| `PATCH /api/admin/projects/:id/logo` | `{ logoMode }`. `upload` / `favicon` are rejected (`400`) while that file doesn't exist. |

`AdminProjectDetail.logo` is `{ mode, url, upload, favicon }`: `url` is the resolved logo (`null` = initials), `upload` and `favicon` describe the stored files (`{ url, mime, width, height, createdAt }`). Logo URLs are `/api/logos/<uuid>?v=<first 16 hex chars of sha256>`.

**Incidents**

| Method & path | Purpose |
|---|---|
| `GET /api/admin/incidents?status=active\|resolved\|all&projectId=&cursor=&limit=` | Includes the project name, cause, start, confirm, end, duration, and notification statuses `{ down, recovered }`. |
| `POST /api/admin/notifications/:id/retry` | Reset a `failed` notification to `pending`. |
| `POST /api/admin/notifications/test` | Send a test email to `ALERT_TO`. Returns success or a sanitised error. |

**GitHub**

| Method & path | Purpose |
|---|---|
| `GET /api/admin/github/status` | `{ configured, valid, login, error, tokenExpiresAt, rateLimit: { remaining, resetAt }, lastAuthErrorAt }`. `valid`/`login` come from `GET /user`, cached 5 min in memory; `error` is the GitHub error kind when `valid` is false. `rateLimit` reflects the headers of the last GitHub response. |
| `GET /api/admin/github/repos?q=` | Repos accessible to the token (`GET /user/repos`, paginated, cached 5 min in memory): `{ owner, repo, isPrivate, defaultBranch, description, pushedAt }`. Used by the picker. |

**Technologies**

| Method & path | Purpose |
|---|---|
| `GET /api/admin/technologies` | All, with usage counts. |
| `GET /api/admin/technologies/icon-search?q=` | Search the Simple Icons catalog on the server: `{ slug, title, hex, path }[]`, max 20. |
| `POST /api/admin/technologies` | `{ name, slug?, simpleIconSlug? }`. If `simpleIconSlug` is given, the server copies `path` and `hex` from simple-icons. |
| `PATCH /api/admin/technologies/:id` · `DELETE /api/admin/technologies/:id` | Edit or delete. Deleting removes the technology from projects; the UI confirms first. |

---

## 6. Authentication

### 6.1 First admin creation (bootstrap)

- **CLI only:** `docker compose exec app node dist/server/cli.js admin:create --username igor`. The password is read from an interactive TTY prompt with no echo, or from `--password-stdin`. It MUST NOT be accepted as an argument, because arguments end up in shell history.
- The CLI refuses if an admin already exists.
- There is **no** web setup wizard. A freshly deployed instance has no window in which a stranger could claim it.
- Until an admin exists, `/admin` shows the login page. Every login attempt fails, and the server logs once: "No admin account. Run `cli admin:create`."

### 6.2 Recovery (VPS owner)

- `cli admin:reset-password --username igor` sets a new password (interactive prompt) and **revokes all sessions**.
- `cli sessions:revoke` revokes all sessions without changing the password.
- Shell access to the VPS is the root of trust. This is deliberate.

### 6.3 Passwords

- Argon2id with OWASP-recommended parameters: `memoryCost: 19456` (19 MiB), `timeCost: 2`, `parallelism: 1`. Stored as a PHC string. On login, `argon2.needsRehash()` triggers a transparent rehash if the parameters change.
- Minimum length 12, maximum 256. No composition rules.
- **Constant-ish timing:** when the username is unknown, verify against a precomputed dummy hash before returning `invalid_credentials`.

### 6.4 Login rate limiting

Implemented in memory (single process). The state is lost on restart, which is acceptable.

- Per IP (from `request.ip`, with `trustProxy` set to the reverse proxy only): **5 failed attempts per 15 minutes**. Further attempts get `429` with `Retry-After`.
- Global: **20 failed attempts per hour** across all IPs triggers a 15-minute global login lock. This protects the single account from distributed guessing. Logged at `warn`.
- A successful login clears the per-IP counter.
- `@fastify/rate-limit` also applies a generic **60 req/min per IP** limit to `/api/auth/*` and **300 req/min per IP** to `/api/public/*`.

### 6.5 Sessions

- **Token:** 32 bytes from `crypto.randomBytes`, base64url, sent in the cookie. The DB stores `sha256(token)`. A leaked DB doesn't yield usable cookies.
- **Cookie:** in production, name `__Host-pm_session`, `HttpOnly; Secure; SameSite=Strict; Path=/`, no `Domain`. `Max-Age` = the remaining absolute lifetime. In development (http://localhost) the name is `pm_session` without `Secure`.
- **Lifetime:** idle 7 days, absolute 30 days (configurable). `last_seen_at` is touched at most every 5 minutes.
- **Validation per request:** look up `sha256(cookie)`, then check both expiries. If either has passed, delete the row, clear the cookie and treat the request as unauthenticated.
- **Rotation:** a new session on every login. A pre-existing session cookie is discarded, which prevents session fixation.
- **Invalidation:** logout deletes the row. Password change deletes all other sessions. The CLI can revoke all. The retention job purges expired rows.

### 6.6 CSRF protection

Defence in depth for every state-changing request (`POST/PUT/PATCH/DELETE`) under `/api/admin/*` and `/api/auth/{logout,password}`:

1. `SameSite=Strict` on the session cookie.
2. **Origin check:** `Origin` (or `Referer` as a fallback) MUST equal `APP_ORIGIN`. A missing Origin on a mutating request is rejected.
3. **Synchronizer token:** the `X-CSRF-Token` header MUST equal `sessions.csrf_token`, compared in constant time. The SPA gets the token from `/api/auth/session` or the login response and keeps it in memory only.

`POST /api/auth/login` applies the Origin check (login CSRF) but naturally has no token.

### 6.7 Route protection

- `auth/plugin.ts` decorates `request.admin` (`null | { userId, username, sessionId, csrfToken }`) in an `onRequest` hook.
- `requireAdmin` preHandler is registered **once** on the `/api/admin` prefix plugin. It is not added per route, so no route can be forgotten.
- A test enumerates every registered route under `/api/admin` and asserts it returns `401` without a session (§15).

### 6.8 Security headers

Set via `@fastify/helmet`:

- `Content-Security-Policy`: `default-src 'self'; script-src 'self' 'sha256-<theme-init>'; style-src 'self'; style-src-attr 'unsafe-inline'; img-src 'self' data:; font-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'`. `style-src-attr 'unsafe-inline'` is needed because Recharts and Radix set inline `style` attributes. The theme init script's hash is computed at build time (see DESIGN.md §4). Two libraries inject `<style>` elements at runtime, which `style-src 'self'` blocks. Sonner's stylesheet is therefore imported statically (`sonner/dist/styles.css`). The scroll-lock rule from Radix's `react-remove-scroll` (`body[data-scroll-locked] { overflow: hidden }`) is copied into `globals.css`. The blocked injections are harmless, but they log CSP violations in the console.
- `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, `Cross-Origin-Opener-Policy: same-origin`, `Cross-Origin-Resource-Policy: same-origin`, `Permissions-Policy: camera=(), microphone=(), geolocation=()`.
- `Strict-Transport-Security` is set by **Caddy** (one place).
- `X-Powered-By` is absent (Fastify doesn't send it).

### 6.9 Logging hygiene

- Pino `redact`: `req.headers.authorization`, `req.headers.cookie`, `res.headers["set-cookie"]`, `*.password`, `*.newPassword`, `*.currentPassword`, `*.token`, `*.csrfToken`.
- Request logging excludes bodies. URLs of public requests are logged, and query strings are allowed (they contain no secrets).
- The Octokit client is constructed with `log` silenced. Its errors are mapped to error kinds before logging. The token never appears in logs or error messages.
- SMTP errors are reduced to `code` and `responseCode` plus a short message before being stored or logged.

---

## 7. Data visibility control

### 7.1 Principles

1. **Private by default:** `is_public = false` on creation.
2. **Allow-list, never deny-list:** public responses are built field by field from explicit rules. Nothing is copied wholesale from DB rows.
3. **Separate models:** `PublicProjectCard` / `PublicProjectDetail` in `src/shared/schemas/public.ts` are separate types from the admin DTOs. They are `.strict()`, so unexpected keys fail parsing in tests and dev.
4. **Two independent layers:**
   1. the DTO builder (`toPublicProject`)
   2. the Fastify response schema, which drops unknown keys at serialisation.
5. **Uniform 404:** private and non-existent look identical on every public route, logos and history included.
6. **No internal ids publicly:** public routes use `public_slug`. Logos use random UUIDs.

### 7.2 The single builder

`src/server/modules/projects/public-dto.ts`:

```ts
export function toPublicProjectCard(p: ProjectAggregate, stats: PublicStatsInput): PublicProjectCard | null
export function toPublicProjectDetail(p: ProjectAggregate, stats: PublicStatsInput): PublicProjectDetail | null
```

`PublicStatsInput` (`statsInput(db, project, now)`) computes uptime and response figures lazily and memoised, so a flag that is off costs no query.

- Returns `null` when `!p.isPublic`. Callers translate `null` into 404.
- Every field is guarded by its `show_*` flag plus the rules in §7.3.
- Used by the public routes **and** by `GET /api/admin/projects/:id/public-preview`. The preview is therefore exactly what visitors get.
- The editor's live preview (before saving) sends the unsaved visibility state to `POST /api/admin/projects/:id/public-preview` with a body of candidate flags. The same builder runs on the server against a merged in-memory copy, and nothing is persisted.

### 7.3 GitHub-derived data rules

| Field | Public repo | Private repo (or `is_private` unknown) |
|---|---|---|
| Repo link (`repoUrl`) | `show_repo_link` | **Never.** The flag is disabled in the UI, with the explanation "Repository is private." |
| Last commit time | `show_last_commit_time` | `show_last_commit_time`. Allowed, since it reveals activity only. |
| Last commit message | `show_last_commit_message` | `show_last_commit_message`. The UI shows a warning: "Commit messages from private repositories may reveal internal details." |
| Commit SHA, URL, author, branch | **Never public in MVP** | Never |
| Repo name and description as display fallback | used when no override | used **only** if `show_name` / `show_description` are on. The UI warns when a public project of a private repo has no name override: "The repository name will be shown publicly." |

When a repo changes from public to private on GitHub, the next sync updates `is_private`. The builder enforces the private rules from then on. No migration of flags is needed.

### 7.4 Monitoring data rules

- `status`: needs `show_status`. Public status values are the same six statuses. Down reasons are **never** public.
- `uptime*`, segments: need `show_uptime`. Segments carry only `{ start, end, state }`.
- Response times: need `show_response_time`. They are always bucketed (24h → 30 min buckets, 7d → 3 h, 30d → 1 day). Raw checks are never public.
- The public app URL needs `show_app_url`. If the URL is hidden but the status is shown, the status is still allowed. This is a deliberate choice for internal tools.
- Incidents, checks, error kinds and HTTP status codes are **admin only**.

### 7.5 Aggregate statistics

`GET /api/public/stats` is computed with SQL restricted to `is_public = 1`:

- `projectCount`: all public projects (the cards are listed anyway). `byStage`: only public projects with `show_stage`.
- `technologyCount`: distinct technologies over public projects with `show_stack`.
- `statusCounts`: only over public projects with `show_status` **and** a monitored URL.
- `lastCommitAt`: max over public projects with `show_last_commit_time`.

Private projects never affect any number. A test creates private projects in every state and asserts that the public stats are unchanged (§15).

### 7.6 Logos

See §11.6. A logo is served to a visitor only if its project is public **and** `show_logo` **and** the file is the currently active logo.

---

## 8. HTTP monitoring algorithm

### 8.1 Scheduling

- Each tick (15 s) runs `SELECT ... FROM monitor_state JOIN projects WHERE next_check_at <= :now AND status != 'paused' AND app_url IS NOT NULL ORDER BY next_check_at LIMIT 100`.
- An **in-flight set** (memory) of project ids prevents the same project from being checked twice concurrently, for example when a manual check overlaps a scheduled one.
- Checks run through the semaphore (`MONITOR_CONCURRENCY`, default 8).
- After a check, `next_check_at` is set:
  - normal: `checked_at + interval`
  - after a failure when `consecutive_failures < failure_threshold`: `now + 20 s` (confirmation re-check)
- Results from one tick are written in a single transaction per check, covering the check row, state update, incident and notification enqueue. This keeps state consistent if the process dies.

### 8.2 `safeFetch` (shared by monitoring and favicon fetching)

`src/server/lib/safe-fetch.ts`:

```ts
safeFetch(url: string, opts: {
  method?: 'GET';
  timeoutMs: number;           // total deadline
  maxRedirects?: number;       // default 5
  maxBodyBytes?: number;       // 0 = cancel body after headers (monitoring)
  accept?: string;
}): Promise<SafeFetchResult>   // { finalUrl, status, headers, body?: Buffer, timings: { startedAt, headersMs }, redirects: number }
```

The algorithm for each hop:

1. **Parse and normalise the URL.**
   - Only `http:` and `https:` are allowed.
   - Reject URLs with userinfo (`user:pass@`).
   - Hostname length must be 253 or less.
   - Any port is allowed.
2. **Resolve the hostname** with `dns.promises.lookup(host, { all: true, verbatim: true })`. If the host is an IP literal, use it directly.
3. **Validate the addresses** (`ip-guard.ts`, using ipaddr.js). Reject if **any** resolved address is outside the `unicast` range, or falls in one of these ranges:

   | Family | Blocked ranges |
   |---|---|
   | IPv4 | `0.0.0.0/8`, `10/8`, `100.64/10`, `127/8`, `169.254/16`, `172.16/12`, `192.0.0/24`, `192.0.2/24`, `192.88.99/24`, `192.168/16`, `198.18/15`, `198.51.100/24`, `203.0.113/24`, `224/4`, `240/4`, `255.255.255.255` |
   | IPv6 | `::/128`, `::1`, `fc00::/7`, `fe80::/10`, `ff00::/8`, `2001:db8::/32`, `64:ff9b::/96`, `2002::/16`, `100::/64`. IPv4-mapped (`::ffff:0:0/96`) and IPv4-compatible addresses are **unwrapped and rechecked** as IPv4. |

   The result is `error_kind = 'blocked_target'`.
4. **Pin the connection** to the validated address. Use an `undici.Agent` per request, `{ connect: { lookup: (host, opts, cb) => cb(null, [{ address: vetted, family }]) }, keepAliveTimeout: 1, pipelining: 0 }`. Pass it as `dispatcher` to `undici.request`, and close it after the response. TLS SNI and certificate validation still use the original hostname. Pinning defeats **DNS rebinding**, because the connection goes to the address we validated, not a second resolution.
5. **Request:** `undici.request(url, { method: 'GET', signal, dispatcher, headers: { 'user-agent': 'ProjectMonitor/1.0 (+https://monitor.igorjoz.com)', accept } })`.
6. **Redirects:** on a `301/302/303/307/308` with a `Location`, resolve it relative to the current URL. Repeat from step 1, up to `maxRedirects` hops (`too_many_redirects` beyond that). A redirect from `https` to `http` is allowed and followed, but the final result records `downgradedToHttp: true` for the admin UI.
7. **Body:**
   - `maxBodyBytes = 0`: call `response.body?.cancel()` immediately after headers. Monitoring always does this, which saves bandwidth and avoids memory buildup.
   - Otherwise: read the stream and abort with `body_too_large` once the limit is exceeded.
   - Every code path MUST consume or cancel the body. This rule exists because undici leaks sockets otherwise.
8. **Deadline:** one `AbortSignal.timeout(timeoutMs)` covers all hops.

`ALLOW_PRIVATE_TARGETS=true` (dev/test only) skips step 3. The integration tests use local servers and toggle it per test, testing both modes.

`undici.request` never follows redirects itself, so step 6 is done by `safeFetch`. For tests, `safeFetch` accepts an injected `resolver` and an `isAllowedAddress` predicate. This makes it possible to test a hop that redirects from an allowed local test server to a blocked address. Production code never passes these options.

### 8.3 One check

```
startedAt = Date.now(); t0 = performance.now()
result = safeFetch(appUrl, { timeoutMs: project.timeout_ms, maxBodyBytes: 0 })
headersMs = round(performance.now() - t0)   // measured when the FINAL response headers arrive
```

- **Response time** is measured to the arrival of the final response's headers, redirect hops included. It includes DNS, TCP, TLS and server processing. Keep-alive is disabled so every check measures a cold connection the same way. The UI labels it **"HTTP response time"** and explains that it isn't page load or render time (DESIGN.md).
- **Success:** final status in `200–399`. With redirects followed manually, a final 3xx can only happen when the redirect has no `Location`, and it counts as success.
- **`outcome`:**
  - `up`: success and `headersMs <= degraded_threshold_ms`
  - `slow`: success and `headersMs > degraded_threshold_ms`
  - `fail`: everything else

### 8.4 Error classification (`classify.ts`)

`ERROR_KINDS` maps errors as follows. Node and undici error codes are read from `err.cause.code`, walking the `cause` chain.

| error_kind | Triggers | Detail example (sanitised) |
|---|---|---|
| `timeout` | `AbortError` / `TimeoutError`, `UND_ERR_CONNECT_TIMEOUT`, `UND_ERR_HEADERS_TIMEOUT`, `ETIMEDOUT` | `No response within 10000 ms` |
| `dns` | `ENOTFOUND`, `EAI_AGAIN`, `EAI_NONAME`, `ENODATA` | `DNS lookup failed (ENOTFOUND)` |
| `tls` | `CERT_HAS_EXPIRED`, `ERR_TLS_CERT_ALTNAME_INVALID`, `DEPTH_ZERO_SELF_SIGNED_CERT`, `SELF_SIGNED_CERT_IN_CHAIN`, `UNABLE_TO_VERIFY_LEAF_SIGNATURE`, `UNABLE_TO_GET_ISSUER_CERT_LOCALLY`, `CERT_NOT_YET_VALID`, `ERR_SSL_*` | `TLS certificate expired` |
| `connection_refused` | `ECONNREFUSED` | |
| `connection_reset` | `ECONNRESET`, `EPIPE`, `UND_ERR_SOCKET`, `ECONNABORTED` | |
| `host_unreachable` | `EHOSTUNREACH`, `ENETUNREACH` | |
| `http_status` | Final status `<200` or `>=400` | `HTTP 503` |
| `too_many_redirects` | more than 5 hops | |
| `invalid_redirect` | malformed `Location`, unsupported protocol | |
| `blocked_target` | SSRF guard | `Target resolves to a non-public address` |
| `invalid_url` | parse failure (shouldn't happen: validated on save) | |
| `unknown` | anything else | `Unexpected error` (full error at `debug` log only) |

### 8.5 Status state machine (`state-machine.ts`, a pure function)

`nextState(prev: MonitorState, check: CheckResult, cfg: MonitorConfig, now) → { state, effects[] }`. The effects are `openIncident`, `updateIncident`, `resolveIncident`, `enqueueNotification`.

| Current | Check outcome | Rule | New status | Effects |
|---|---|---|---|---|
| any non-down | `up` | reset counters | `operational` | – |
| any non-down | `slow` | `consecutive_slow += 1`; if `>= 2` → degraded, else keep the current status (`pending` → `operational`) | `degraded` / unchanged | – |
| any non-down | `fail` | `consecutive_failures += 1`; set `first_failure_at` if 0; if `< failure_threshold` → **keep the status**, schedule the confirmation re-check in 20 s | unchanged | – |
| any non-down | `fail` | `consecutive_failures >= failure_threshold` | `down` | `openIncident(started_at = first_failure_at, confirmed_at = now)`, `enqueueNotification('down')` |
| `down` | `fail` | | `down` | `updateIncident(last_error_kind, failed_check_count++)` |
| `down` | `up`/`slow` | recovery after 1 success; the slow streak restarts at the outage, so a single slow recovery check gives `operational` and a second consecutive slow one gives `degraded` | `operational` / `degraded` | `resolveIncident(resolved_at = check.checked_at)`, `enqueueNotification('recovered')` |

- `pending`: the initial state after creation, URL change or resume, until the first check. While `pending` with unconfirmed failures, the UI shows "Pending · verifying".
- `paused`: set by pause or archive, never by checks. Checks don't run while paused.
- `not_monitored`: derived from `app_url IS NULL`.
- A success resets `consecutive_failures` and `first_failure_at`. A non-slow success resets `consecutive_slow`.
- **Degraded never creates an incident and never sends email** in MVP (simplification §21).

**False-alarm reduction:** with the default `failure_threshold = 2` and a 20 s re-check, a down event is confirmed about 20 s after the first failure. One-off blips never alert. Confirmed incidents are back-dated to the first failure, so their duration is accurate.

### 8.6 Manual check

`POST /api/admin/projects/:id/check` runs the same `runCheck(projectId, { manual: true })` path. It respects the in-flight set: if a check is already running, it awaits that check and returns its result. It is throttled to one per 10 s per project. Manual checks are stored as normal checks (`is_manual = 1`), count towards statistics and may confirm incidents.

### 8.7 Pause / resume / URL change / archive

- **Pause:**
  - set `monitoring_enabled = false` and `status = paused`
  - insert `monitor_pauses(started_at = now, reason = 'manual')`
  - if an incident is open, resolve it at `now` and **do not** send a recovery email (`notifications.status = 'cancelled'` for `recovered`; the Incidents view marks it "Closed by pause")
- **Resume:** close the pause row, set `status = pending`, `next_check_at = now`, and reset the counters.
- **Archive** (stage set to `archived`): behaves like pause, with `reason = 'archived'`. Un-archiving (any other stage) **auto-resumes**: `monitoring_enabled = true`, the pause is closed and a check is scheduled, even if the project had been paused manually before it was archived.
- **URL change:** treated as pause and resume in one step (`reason = 'url_changed'`), resetting state so the history of the old URL doesn't mix with the new one.
- **URL removed:** close the open incident as above, delete `monitor_state`, so the status becomes `not_monitored`.

### 8.8 URL validation on save

The URL must be absolute `http(s)`, without userinfo or fragments, at most 2048 characters. On save, the server performs **only syntactic** validation plus a DNS + ip-guard pre-check. On a block it returns the warning "This URL resolves to a private address and can't be monitored." The admin can still save. Checks will then record `blocked_target`, which makes SSRF attempts visible but harmless.

---

## 9. Incident management and notifications

### 9.1 Incident lifecycle

```
first fail ──► (unconfirmed streak, no incident row) ──► threshold reached ──► INCIDENT OPEN
                                                    │                              │
                                     success before threshold                 first success
                                                    ▼                              ▼
                                               discarded                   INCIDENT RESOLVED
```

- The **partial unique index** guarantees at most one open incident per project. Opening runs in the same transaction as the state update.
- `duration = (resolved_at ?? now) - started_at`.
- **Cause** = `cause_kind` + `cause_http_status` + `cause_detail` from the confirming check. `last_error_kind` tracks changes (e.g. timeout → 502).
- If the process restarts during an incident, the incident stays open and the next check continues the state machine. If the downtime overlaps a system gap, the incident still spans the gap. The UI notes "Monitor was offline during part of this incident" when a `system_gaps` row overlaps.

### 9.2 Notification events

| Event | When | Content |
|---|---|---|
| `down` | incident opened | Project name, URL, "DOWN", cause (kind + HTTP status, human readable), started at (UTC and Europe/Warsaw), confirmed at, link to the admin project page. |
| `recovered` | incident resolved | Project name, URL, "RECOVERED", started at, resolved at, **duration** (e.g. `12 min 40 s`), cause, link. |

The subject format is `[DOWN] Globemory — HTTP 503` / `[RECOVERED] Globemory — down for 12m 40s`. Emails are plain text plus simple HTML (`templates.ts`, no template engine), with no external images. The admin display name is used even if the project isn't public.

### 9.3 De-duplication

- `UNIQUE (incident_id, event)` on `notifications`. The enqueue is `INSERT ... ON CONFLICT DO NOTHING`. Neither a retry nor a restart can create duplicates.
- At most one `down` and one `recovered` per incident.

### 9.4 Delivery (outbox job, every 30 s)

1. `SELECT * FROM notifications WHERE status='pending' AND next_attempt_at <= now ORDER BY id LIMIT 10`.
2. For each row, **mark the attempt first:** `attempts += 1`, `next_attempt_at = now + backoff(attempts)`, committed. Then send. If the process crashes mid-send, the worst case is one duplicate email after the backoff. This "at least once" tradeoff is accepted.
3. On success: `status = 'sent'`, `sent_at = now`.
4. On error: store the sanitised `last_error`. Backoff schedule, measured after attempt n: **1, 5, 15, 60, 240 min**. After 6 failed attempts: `status = 'failed'`. The Incidents view shows a red "Email failed" badge with a **Retry** button.
5. If SMTP isn't configured: `status = 'skipped'` immediately.
6. **Late down:** when a `recovered` row is enqueued and the `down` row for the same incident is still `pending`, the `down` row is set to `cancelled`. The recovery email then says "This outage was not reported earlier because email delivery failed" and includes the start time and duration.
7. Nodemailer transport: `pool: false`, `connectionTimeout: 10s`, `greetingTimeout: 10s`, `socketTimeout: 20s`.

### 9.5 Same-VPS limitation (must be documented in README)

The monitor cannot alert about a full outage of its own VPS (power, kernel, network, Docker daemon). The same applies to projects hosted on that VPS when the whole server is down. Mitigations:

- **Optional heartbeat** (`HEARTBEAT_URL`): the app pings an external dead-man's switch every minute while its monitor loop is healthy. If pings stop, that external service alerts. It is off by default, and no code depends on it.
- `system_gaps` makes monitor downtime visible after the fact and excludes it from uptime math (§12.4).

---

## 10. GitHub integration

### 10.1 Token

- **Fine-grained PAT** created by Igor. Resource owner: the personal account (and orgs if needed). Repository access: **only selected repositories**.
- Permissions: **Metadata: Read-only** (mandatory) and **Contents: Read-only**, which is needed for commits on private repos. Nothing else.
- Kept in `GITHUB_TOKEN` (env, backend only). It never reaches the frontend, logs or the DB.
- **Expiry:** GitHub returns `github-authentication-token-expiration` on responses. The server stores it in `app_kv.github_token_expires_at`. The admin dashboard shows a warning 14 days before expiry and an error when it has expired or returns 401.

### 10.2 API calls per sync

For one project:

1. `GET /repos/{owner}/{repo}` with `If-None-Match: repo_etag`. On `200`, update the metadata fields and the ETag. On `304`, there's no change.
2. Compute `tracked_branch = branch_override ?? default_branch`.
3. `GET /repos/{owner}/{repo}/commits/{tracked_branch}` with `If-None-Match: commit_etag`, which returns the latest commit. Store:
   - `sha`
   - `commit.committer.date`, falling back to `commit.author.date`
   - the first line of `commit.message`, truncated to 300 characters
   - `author.login ?? commit.author.name`
   - `html_url`

A `304` response doesn't count against the primary rate limit. A full sync of 50 projects is at most 100 requests, and usually almost all of them return 304.

The ETag must be sent through Octokit with `headers: { 'if-none-match': etag }`. Octokit throws `RequestError` with `status 304`, which must be treated as success-unchanged.

### 10.3 Schedule and concurrency

- The `github` job runs every 15 min. It processes projects sequentially (concurrency 1) with a 250 ms delay between them. That's plenty for under 50 repos and keeps rate limiting simple.
- A sync is also triggered on project creation, on repo change, and by manual "Sync now" (throttled to one per 10 s per project).
- If `app_kv.github_rate_limit_reset_at > now`, the job skips the whole run. A single-project sync (create, repo change, "Sync now") during that window records `rate_limited` without calling GitHub.
- The `github` job is registered only when `GITHUB_TOKEN` is set. Repos are processed least recently attempted first. A rate-limit response stops the run.
- Every request has a 15 s deadline. Concurrent syncs of the same project share one run.

### 10.4 Error handling

| Situation | Detection | Behaviour |
|---|---|---|
| Token missing | no env | GitHub UI shows "Not configured". Sync is skipped. |
| Token invalid / expired | `401` | `sync_error_kind = 'auth'` for all projects. Store `github_last_auth_error_at`. Stop the run. Show a dashboard banner. |
| No access / repo deleted / renamed beyond redirect | `404` | `not_found`. Keep the old data. The UI shows "Repository not found or token has no access." |
| Repo renamed | `301` (Octokit follows) | Update `owner`/`repo` from the response `full_name`. |
| Empty repo | `409` on commits | `empty`. Clear the commit fields. The UI shows "No commits yet." This is not a failure: `sync_status = 'ok'` (with `sync_error_kind = 'empty'`) and `last_sync_success_at` advances, because the metadata synced. |
| Branch missing | `404`/`422` on commits with a valid repo | `branch_missing`. The UI suggests the default branch. |
| Primary rate limit | `403`/`429` with `x-ratelimit-remaining: 0` | `rate_limited`. Store `reset_at` from `x-ratelimit-reset`. Skip until then. |
| Secondary rate limit | `403`/`429` with `retry-after` | Same as above, using `retry-after`. |
| No access (fine-grained PAT) | `403` without rate-limit headers | `not_found` on the repo call, `branch_missing` on the commit call. |
| Network / 5xx | others | `network` (no response, timeout, 5xx) / `unknown` (anything else). Retry on the next cycle. |

Successful responses clear `app_kv.github_last_auth_error_at`. A repo rename is followed only if the new `owner/repo` isn't linked to another project.

**On any failure:** keep the last good fetched values, set `sync_status = 'error'`, `last_sync_attempt_at = now`, and leave `last_sync_success_at` unchanged. The UI shows the stale notice: "GitHub data last updated 3 hours ago. Last sync failed: rate limited."

### 10.5 Name and description

- Fetched values (`github_repos.name`, `description`) and overrides (`projects.name_override`, `description_override`) are separate columns. A sync **only ever writes** to `github_repos`.
- Display name = override ?? fetched. The editor shows both: "GitHub: `globemory-web-app`" under the field, with a **Reset to GitHub value** action, which sets the override to `null`.
- An empty-string override is normalised to `null`.

### 10.6 Repository picker

`GET /api/admin/github/repos` lists repos accessible to the token, sorted by `pushed_at`. The editor uses a searchable combobox. Manual `owner/repo` entry is also possible, including pasting a full GitHub URL, which is parsed client-side and validated by a sync.

### 10.7 Semantics

The UI always says **"Last commit"** or **"Last activity"**, and never "Deployed" or "Released". The relative time ("2 hours ago") is computed **in the frontend** from `lastCommitAt` with `Intl.RelativeTimeFormat('en')`. It refreshes every 60 s through a shared ticker hook, and the absolute time appears in a `title`/tooltip.

---

## 11. Project logo management

### 11.1 Sources and resolution order

`logo_mode`:

- `auto` (default): uploaded → favicon → initials
- `upload`
- `favicon`
- `initials`

The resolved logo is computed on the server and sent as `{ url }` or `{ initials }` (admin DTOs: `logo.url`, `null` meaning initials). The resolution is one function, `resolvedLogoFileId` (`src/server/modules/logos/service.ts`), shared by the DTOs and the access check in §11.6.

### 11.2 Upload

- `POST /api/admin/projects/:id/logo` with `@fastify/multipart`: `limits: { fileSize: 1 MiB, files: 1, fields: 0 }`. Caddy `request_body max_size 2MB`.
- Accepted inputs: PNG, JPEG, WebP, GIF (first frame) and SVG. The type is detected from **magic bytes**, never from the extension or client MIME type. SVG is detected by an XML root `<svg`.
- **Processing with sharp:** `sharp(buf, { limitInputPixels: 4096*4096, animated: false }).resize(256, 256, { fit: 'contain', background: transparent }).webp({ quality: 90 })`.
  - SVG is **rasterised** (librsvg), so scripts and external references never reach the browser.
  - Output is always `image/webp` with metadata stripped.
- SVG is rendered at a density that yields at least 256 px (instead of upscaling a small raster). Corrupt or undecodable input returns `400 invalid_image`.
- Write to a temp file, then `rename` into `uploads/logos/<uuid>.webp` (atomic). Insert the `files` row, set `logo_upload_file_id`, then delete the previous upload file. If the transaction fails, the new file is removed.
- Multipart parsing is registered only on the upload route (`limits: { fileSize: 1 MiB, files: 1, fields: 0, parts: 1 }`). The size is also checked in the browser before uploading.

### 11.3 Favicon discovery

Triggered when the URL is set or changed (in the background, after the request), and by manual re-fetch. It doesn't run on a schedule. One discovery runs per project at a time; a result is dropped if the URL changed while it was running.

1. `safeFetch(appUrl, { maxBodyBytes: 512 KiB, timeoutMs: 8000, accept: 'text/html' })`.
2. Parse `<link rel>` tags with a small regex/tokenizer over the `<head>`. Pull in no HTML parser dependency. Candidates, in order:
   1. `apple-touch-icon`
   2. `icon` with `type=image/svg+xml`
   3. the `icon` with the largest `sizes`
   4. any `icon`
   5. `/favicon.ico`
   - Relative hrefs are resolved against the final URL. Only `http(s)` candidates are kept, deduplicated, at most 6.
   - If the page itself fails (timeout, 5xx, body over 512 KiB), `/favicon.ico` is still tried. A `blocked_target` or invalid URL stops discovery entirely.
3. Fetch the first candidate that succeeds via `safeFetch` (`maxBodyBytes: 512 KiB`, 8 s each). Success means `200` with bytes whose magic matches a supported type; the `Content-Type` header is ignored.
4. If it is PNG, JPEG, WebP, GIF or SVG, run it through the same sharp pipeline, producing a 256 px WebP. Small icons are upscaled with `kernel: nearest` when ≤ 32 px, to avoid blur.
5. If it is ICO (magic `00 00 01 00`), first try to extract the largest embedded PNG entry (parse the ICO directory, around 30 lines). If that fails, store the raw ICO as `image/x-icon`, limited to 256 KiB.
6. On failure, keep the previous favicon if any, and log at `info`. Auto mode falls back to initials.

### 11.4 Initials fallback

Rendered **client-side** (`LogoAvatar`): 1–2 letters from the display name (`Globemory` → `G`, `Pocket Ledger` → `PL`). The background color is chosen deterministically from a fixed palette by a hash of the slug (DESIGN.md §7.5). Nothing is stored.

### 11.5 Technology icons (Simple Icons)

- The `simple-icons` package is used **only on the server** (it is large).
- When a technology is created with `simpleIconSlug`, the server copies `path` and `hex` into the `technologies` row. The frontend renders `<svg viewBox="0 0 24 24"><path d={iconPath}/></svg>`. There is no runtime dependency on the package in the browser, which keeps the bundle small.
- If a brand isn't in Simple Icons (some brands were removed for trademark reasons), the technology shows a neutral Lucide `Code2` glyph.
- Simple Icons are CC0, but brand marks remain trademarks. Use them only as small identification badges.

### 11.6 Serving and access control

`GET /api/logos/:fileId`:

1. Look up `files` by UUID. If it is missing, return 404.
2. Determine **access**:
   - The admin session is valid → allowed.
   - Otherwise allowed only if `project.is_public AND project.show_logo AND the file is the project's currently resolved logo`. Anything else returns **the same 404**.
3. Stream the file from disk with the stored MIME type. Headers:
   - `X-Content-Type-Options: nosniff`
   - `Content-Security-Policy: default-src 'none'; sandbox`
   - `Content-Disposition: inline`
   - Cache:
     - public and the `?v=` matches sha256: `Cache-Control: public, max-age=86400, immutable`
     - public without a matching `?v=`: `Cache-Control: public, max-age=300`
     - admin-only: `Cache-Control: private, no-store`
   - Malformed ids (not a UUID v4) return the same 404 without touching the DB.
4. Files live outside any static directory. `@fastify/static` serves only `dist/web`. There is no public uploads directory at all.

---

## 12. Data retention and aggregation

### 12.1 Policy

| Data | Retention | Mechanism |
|---|---|---|
| `checks` (raw) | **30 days** | Daily job deletes `checked_at < now - 30d` in batches of 5,000 rows (`DELETE ... WHERE id IN (SELECT id ... LIMIT 5000)`), looping with a yield (`setImmediate`) between batches. |
| `check_rollups_hourly` | **400 days** | Daily delete. |
| `incidents` | forever | Small. |
| `notifications` | 90 days (sent/cancelled/skipped); `failed` kept until the incident is deleted | Daily delete. |
| `monitor_pauses`, `system_gaps` | 400 days | Daily delete. |
| `sessions` | until expiry | Daily purge. |
| `files` orphans | immediately on replace; daily sweep of files on disk with no row | Retention job. |

After deletion: `PRAGMA incremental_vacuum(2000)` and `PRAGMA optimize`. A weekly `PRAGMA wal_checkpoint(TRUNCATE)` runs on Sunday.

### 12.2 Uptime calculation (correct with missing data)

**Definitions.** For a project and window `[A, B)`:

- **Coverage interval of a check:** `[t_i, min(t_{i+1}, t_i + 2 × interval))`, where `t_{i+1}` is the next check. A check "vouches" for at most two intervals. Beyond that, there's no data.
- **Covered time `C`:** the total length of the coverage intervals clipped to `[A, B)`, minus overlaps with `monitor_pauses` and `system_gaps`. No checks happen in pauses, so they are naturally uncovered. Subtracting gaps is a safety net.
- **Down time `D`:** the total overlap of confirmed incidents `[started_at, resolved_at ?? now)` with `[A, B)`, **intersected with covered time**, minus overlaps with pauses and system gaps. A system gap during an incident therefore counts as unknown, not down.
- **Uptime** = `(C − D) / C`, shown with 2 decimals (`99.95%`). If `C < min(5 min, (B − A) / 2)`, show **"No data"** (`null`). The threshold is absolute rather than a share of the window, so a project monitored for a few hours still gets a 7 d / 30 d figure. **Young projects:** when the first kept check (or rollup) is later than the range start, the summary figures (uptime, coverage, down/degraded/paused time) are computed over `[first check, now)` and the response carries `since`; the UI labels the figure "Since first check …". Once history spans the whole range, `since` is `null` and the full range is used. Bar segments always span the full range; those before the first check render as No data.
- **Coverage** = `C / (B − A − paused_time)`. The UI shows it in a tooltip ("Data coverage 97.3%") and as a warning chip when under 90%.
- Degraded time counts as **up** for uptime. It is shown separately in the bars.
- Unconfirmed failures (blips before confirmation) count as **up**, because they were not confirmed as an outage.

Missing data is **never counted as up**. It is excluded and made visible through the coverage figure.

### 12.3 Hourly rollups

The `rollup` job runs at `:02` every hour and processes every completed hour in `(last_rolled_hour, floor(now) − 1h]` for each project that has checks or state. It uses the rules in §12.2, clipped to the hour, and fills `covered_ms`, `down_ms`, `degraded_ms`, `paused_ms`, counts, and response-time statistics. The p95 is computed in JS from that hour's samples (≤ 120 values). Writes are idempotent (`INSERT OR REPLACE`).

If the process was down for several hours, the job catches up on all missing hours on the next run. Raw data is kept for 30 days, so any hour within that window can be (re)computed. A `cli rollups:rebuild --days 30` command exists for repairs.

### 12.4 System gaps (monitor offline)

At startup, `app_kv.last_tick_at` is compared with now (§2.4). If more than 120 s have passed, a `system_gaps` row is inserted. Gaps are:

- excluded from coverage and downtime (§12.2)
- shown in uptime bars as a distinct **"Monitor offline"** segment state
- listed in `GET /api/admin/system`

### 12.5 Query strategy

| Range | Source | Buckets (bars) | Chart buckets |
|---|---|---|---|
| 24 h | raw `checks` plus incidents, pauses and gaps (computed in JS, about 1,440 rows per project) | 48 × 30 min | 30 min: avg, min, max, p95 |
| 7 d | `check_rollups_hourly` (168 rows) plus raw checks for the current partial hour | 56 × 3 h | 3 h (from hourly: weighted avg via `rt_sum/rt_count`, min of mins, max of maxes, max of p95 as an upper bound) |
| 30 d | rollups (720 rows) plus the current hour raw | 30 × 1 day (UTC days) | 1 day |

**Segment state:** `down` if there is any confirmed down overlap. Otherwise `degraded` if degraded_ms ≥ 10% of covered. Otherwise, whichever of `up` (covered), `paused`, `offline` (system gap) or `no_data` (the rest) has the largest share of the bucket. The largest share was chosen over fixed 50% thresholds, so that a bucket split three ways still gets a sensible state. The tooltip shows uptime %, coverage and down minutes for the segment.

Results for public endpoints are memoised in memory for 60 s per `(slug, range)`.

---

## 13. Design system

The complete visual specification is in **[DESIGN.md](DESIGN.md)**: tokens, typography, spacing, components, status language, charts, view layouts, accessibility and motion. In summary:

- The style blends three directions: Developer Command Center (Linear/Vercel-like precision), Modern Bento (modular card grids, generous space) and Living Portfolio (personal, tied to igorjoz.com).
- The **Midnight & Indigo** palette is mapped to semantic tokens, with a light theme derived from it. Themes are Dark (default), Light and System, stored in `localStorage`.
- **Geist** and **Geist Mono** are self-hosted.
- Status is always conveyed by **icon + label + color**, never by color alone.
- Avoid heavy gradients, neon, glassmorphism and decorative animation.

Implementation rule: Tailwind 4 `@theme` tokens in `src/web/styles/globals.css` are the only source of colors. Components MUST NOT use raw hex values or Tailwind palette colors (`bg-indigo-500`), only semantic tokens (`bg-surface`, `text-muted`, `text-success`).

---

## 14. View and component architecture

### 14.1 Routes (SPA)

| Path | View | Access |
|---|---|---|
| `/` | Public Dashboard | public |
| `/p/:slug` | Public Project page (detail of a public card), lazy-loaded so the home chunk carries no Recharts | public |
| `/login` | Login | public (redirects to `/admin` if logged in) |
| `/admin` | Admin Dashboard | admin |
| `/admin/projects/new` | Project Editor (create) | admin |
| `/admin/projects/:id` | Project Details | admin |
| `/admin/projects/:id/edit` | Project Editor (edit) | admin |
| `/admin/incidents` | Incidents | admin |
| `/admin/technologies` | Technologies catalog | admin |
| `/admin/system` | System status (jobs, gaps, GitHub token, SMTP test, DB size) | admin |
| `*` | Not found | public |

Fastify serves `index.html` for any non-`/api` GET that isn't a static file (SPA fallback), and returns 404 for unknown `/api/*`. Admin routes are guarded client-side by `useSession()`. Real enforcement is server-side, and the client guard is for UX only.

### 14.2 Data fetching

- `src/web/lib/api.ts`:
  - `fetch` with `credentials: 'same-origin'`
  - adds `X-CSRF-Token` on mutations
  - maps the error envelope to `ApiError`
  - on `401` in admin, redirects to `/login?next=…`
- TanStack Query keys are centralised in `query-keys.ts`.
- Polling:
  - public dashboard every 60 s
  - admin dashboard and project details every 30 s
  - `refetchOnWindowFocus: true`
- Mutations invalidate the affected keys. The manual check and sync buttons show inline results.
- Admin pages are code-split (`React.lazy`) so public visitors don't download admin code or chart-heavy bundles they don't need.

### 14.3 Component tree (main pieces)

```
App
├─ ThemeProvider (dark|light|system, localStorage 'pm-theme')
├─ QueryClientProvider
└─ Router
   ├─ PublicLayout (Header: wordmark + ThemeToggle + discreet "Sign in" | Footer)
   │  ├─ PublicDashboardPage
   │  │  ├─ Hero ("Always building.")
   │  │  ├─ PublicStatsStrip → StatCard×4
   │  │  ├─ ProjectFilters (StageFilter, TechFilter) – URL query state
   │  │  └─ BentoGrid → PublicProjectCard×n
   │  │        ├─ LogoAvatar, StageBadge, StatusBadge, TechBadge×n
   │  │        ├─ UptimeBar (mini, 30d) [if exposed]
   │  │        └─ RelativeTime (last commit) [if exposed]
   │  └─ PublicProjectPage (UptimeBar 24h/7d/30d, ResponseTimeChart [if exposed])
   ├─ LoginPage
   └─ AdminLayout (Sidebar/Topbar: Dashboard, Incidents, Technologies, System; user menu; ThemeToggle)
      ├─ DashboardPage
      │  ├─ SummaryStats (Operational / Degraded / Down / Not monitored, active incidents)
      │  ├─ MonitorFreshness ("Last check 12 s ago" / warning if > 90 s)
      │  ├─ ActiveIncidentsPanel
      │  ├─ RecentActivityPanel (last commits)
      │  ├─ Toolbar (Search, Filters, Sort, View toggle grid|table, "New project")
      │  ├─ AdminProjectGrid → AdminProjectCard (+ QuickEdit popover: stage, public toggle, pause)
      │  └─ AdminProjectTable (shadcn Table)
      ├─ ProjectDetailsPage
      │  ├─ ProjectHeader (logo, name, description, stage, status, actions: Check now, Sync, Edit)
      │  ├─ UptimeSummary (24h/7d/30d + coverage) + UptimeBar (range tabs)
      │  ├─ ResponseTimeChart (range tabs, threshold line) + ResponseStats
      │  ├─ IncidentList (project)
      │  ├─ GitHubPanel (last commit, sync state, StaleNotice)
      │  ├─ MonitoringSettingsSummary
      │  └─ VisibilitySummary + PublicCardPreview
      ├─ ProjectEditorPage (sections: Basics, GitHub, Logo, Stack, Stage, Monitoring, Visibility; sticky PublicCardPreview)
      ├─ IncidentsPage (tabs Active / Resolved, table with notification status + retry)
      ├─ TechnologiesPage
      └─ SystemPage
```

Shared primitives come from shadcn/ui: Button, Input, Textarea, Select, Combobox (Command + Popover), Switch, Checkbox, Tabs, Table, Dialog, AlertDialog, DropdownMenu, Tooltip, Popover, Badge, Card, Skeleton, Separator, Sonner (toasts), Form.

### 14.4 Frontend rules

- Times are formatted with `Intl.DateTimeFormat` in the browser's time zone. Durations use `format.ts` (`12m 40s`, `3h 5m`, `2d 4h`).
- All numbers use Geist Mono with tabular numerals.
- Every data view has explicit **loading** (Skeleton), **empty** and **error** states (DESIGN.md §9).
- The UI language is English.

---

## 15. Testing strategy

Vitest only. There are no E2E/Playwright tests (out of scope). Tests are colocated as `*.test.ts(x)`. `vitest.config.ts` defines two projects: `server` (environment `node`) and `web` (environment `jsdom`).

### 15.1 Unit tests (pure logic, highest value)

| Module | What to cover |
|---|---|
| `ip-guard` | every blocked range in §8.2. IPv4-mapped IPv6 (`::ffff:127.0.0.1`), IPv6 loopback, public addresses allowed, decimal/octal IPv4 literals (`http://2130706433/`, `http://0177.0.0.1/`) are normalised by the WHATWG URL parser and then blocked |
| `classify` | each error code maps to the right `error_kind`, and the `cause` chain is walked |
| `state-machine` | the full transition table in §8.5: blip then recovery (no incident), confirmation at threshold, back-dated start, recovery, slow streaks, threshold = 1, effects emitted exactly once |
| uptime math (`stats.ts`) | coverage caps, gaps, pauses, incidents spanning windows, an incident overlapping a system gap, an empty window → `null`, rounding |
| rollup | hour clipping, idempotency, catch-up |
| `public-dto` | every `show_*` flag on/off; private repo rules (§7.3); `null` for private projects; output parses with `.strict()` schema; **snapshot of allowed key sets** |
| backoff / outbox | schedule, late-down cancellation, `failed` after 6 attempts |
| GitHub error mapping | 401, 404, 409, 422, 403 rate limit, secondary limit, 304 |
| favicon `<link>` parsing | the candidate order and relative URL resolution |
| `relative-time` (web) | `just now`, minutes, hours, days, months, future dates clamped |
| `format` (web) | durations, percentages, ms |

### 15.2 Integration tests (Fastify `inject`, real SQLite temp file)

`buildApp({ db, config, clock, mailer, github, fetchImpl })` accepts injected dependencies. Each test gets a fresh temp DB with migrations applied.

- **Auth:**
  - login success and failure
  - cookie flags
  - an expired session is rejected
  - logout invalidates
  - a password change revokes other sessions
  - per-IP rate limit → 429
  - unknown user timing path (verify the dummy hash was called)
- **CSRF:** a mutation without the header → 403, a wrong token → 403, a wrong Origin → 403, a correct request → 2xx.
- **Route protection:** iterate `app.printRoutes()` / the route registry for `/api/admin/*` and assert 401 without a session.
- **Visibility leakage matrix:**
  - Create projects covering public/private × each flag × public/private repo.
  - Assert:
    1. Private slugs return 404 on every public endpoint, including uptime, response times and logos.
    2. Public responses contain only allowed keys.
    3. `/api/public/stats` is unchanged after adding private projects in `down` state.
    4. Logo UUIDs of private projects return 404 without a session and 200 with one.
- **Monitoring:**
  - A local `http.createServer` with routes returning 200, 503, slow (sleep), hang (timeout), redirect chain, redirect loop, redirect to `127.0.0.1` (blocked when the guard is enabled), and a connection-reset socket.
  - Self-signed TLS via a generated cert fixture → `tls`.
  - Tests run with `ALLOW_PRIVATE_TARGETS=true` except the SSRF tests.
- **DNS rebinding:** inject a resolver returning a public IP first and `127.0.0.1` second. Assert the connection uses the vetted address, or is blocked.
- **Scheduler:** with `vi.useFakeTimers()` and an injected clock, a slow check doesn't cause overlapping checks of the same project. Concurrency never exceeds the semaphore.
- **Incidents + notifications:** fail × 2 → one incident, one `down` notification. A restart in between (rebuild the app on the same DB) creates no duplicates. Recovery → one `recovered`. Nodemailer `jsonTransport` (or a fake mailer) captures the content: name, URL, times, duration.
- **GitHub:** Octokit is constructed with a custom `request.fetch` stub that serves fixtures. Cover the 304 path, failure keeping old data, overrides not overwritten.
- **Logos:** upload PNG → stored WebP; an SVG with `<script>` → rasterised WebP; a polyglot/oversized file → 400/413; a wrong magic number → 400.
- **Retention:** batch deletion respects the cutoff, and rollups remain.
- **Backup CLI:** creating a backup while writes happen produces a DB that passes `PRAGMA integrity_check`.

### 15.3 Component tests (light)

`StatusBadge` (icon + label for each status), `UptimeBar` (accessible labels and no-data pattern), `RelativeTime`, `PublicProjectCard` (hides absent fields gracefully), `ThemeToggle` (persists). Use Testing Library. Don't snapshot large trees.

### 15.4 Quality gates

`npm run typecheck && npm run lint && npm test` MUST pass before a stage is considered done. CI (optional GitHub Actions workflow, added in M12) runs the same commands plus `docker build`. Coverage targets apply only to `src/server/modules/monitoring`, `auth`, `lib` and `public-dto`: at least 90% lines. There is no global coverage gate.

---

## 16. Deployment and maintenance

### 16.1 Topology

- The VPS runs Docker Engine (with the Compose plugin) and **host Caddy**, which already serves igorjoz.com and other sites from `/etc/caddy/Caddyfile` (one imported file per site). The existing Caddy is reused. A proxy in a container would duplicate it.
- DNS: a wildcard `*.igorjoz.com` A/AAAA record points every subdomain at the VPS, so `monitor.igorjoz.com` needs no DNS change of its own.
- One container, `app`, listens on port 3000 inside the container and is published on `127.0.0.1:3200` (never on a public interface). Host port 3000 is taken by another app on the VPS.
- Data lives in `./data` on the host, bind-mounted to `/data`:
  - `monitor.db`, `-wal`, `-shm`
  - `uploads/logos/`
  - `backups/`

### 16.2 Dockerfile (outline)

```dockerfile
# syntax=docker/dockerfile:1
FROM node:24-bookworm-slim AS deps
RUN apt-get update && apt-get install -y --no-install-recommends python3 make g++ \
  && rm -rf /var/lib/apt/lists/*              # better-sqlite3 has no prebuilt binary for Node 24 (risk R1)
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci

FROM deps AS build
COPY . .
RUN npm run build && npm prune --omit=dev

FROM node:24-bookworm-slim AS runtime
ARG GIT_SHA=dev
ENV NODE_ENV=production DATA_DIR=/data PORT=3000 GIT_SHA=$GIT_SHA
WORKDIR /app
RUN groupadd -r app && useradd -r -g app -u 10001 app && mkdir -p /data && chown app:app /data
COPY --from=build --chown=app:app /app/node_modules ./node_modules
COPY --from=build --chown=app:app /app/dist ./dist
COPY --from=build --chown=app:app /app/drizzle ./drizzle
COPY --from=build --chown=app:app /app/package.json ./
USER app
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:3000/healthz').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "dist/server/index.js"]
```

Use the Debian slim base, not Alpine. Prebuilt binaries for argon2 and sharp target glibc, and Alpine/musl may require compiling them. better-sqlite3 is compiled from source in the build stages (the toolchain never reaches the runtime image).

### 16.3 docker-compose.yml (outline)

```yaml
services:
  app:
    build: { context: ., args: { GIT_SHA: "${GIT_SHA:-dev}" } }
    image: projects-monitor:latest
    restart: unless-stopped
    env_file: .env
    ports: ["127.0.0.1:3200:3000"]
    volumes: ["./data:/data"]
    networks: [monitor]
    stop_grace_period: 15s
    logging:
      driver: json-file
      options: { max-size: "10m", max-file: "5" }
    deploy:
      resources:
        limits: { memory: 512m }

networks:
  monitor:
    ipam:
      config: [{ subnet: 192.168.200.0/29, gateway: 192.168.200.1 }]
```

- The **fixed subnet** makes the gateway address stable. Requests from host Caddy to the published port reach the app from that gateway (`192.168.200.1`), not from `127.0.0.1`, so it is listed in `TRUST_PROXY`.

- **Auto-start after a VPS reboot:** run `systemctl enable docker`. `restart: unless-stopped` restarts the container on boot and after crashes.
- **Log rotation:** the json-file driver with `max-size`/`max-file`, about 50 MB maximum. The app logs JSON to stdout (pino).
- `.env` lives on the server only, with `chmod 600`. `.env.example` is committed.

### 16.4 Caddy (`deploy/caddy/monitor.igorjoz.com.caddy`)

Installed as `/etc/caddy/monitor.caddy` and imported from `/etc/caddy/Caddyfile` (`import /etc/caddy/monitor.caddy`), like the VPS's other sites.

```caddy
monitor.igorjoz.com {
	encode zstd gzip
	request_body {
		max_size 2MB
	}
	header {
		Strict-Transport-Security "max-age=63072000; includeSubDomains"
		-Server
	}
	reverse_proxy 127.0.0.1:3200 {
		transport http {
			response_header_timeout 30s
		}
	}
	log {
		output file /var/log/caddy/monitor.log
	}
}
```

- **HTTPS:** Caddy obtains and renews the certificate itself (HTTP-01) and redirects HTTP to HTTPS. No certbot.
- Apply changes with `sudo -u caddy caddy validate --config /etc/caddy/Caddyfile && sudo systemctl reload caddy`. A reload doesn't drop the other sites' connections, and an invalid config is rejected without affecting them. Run `validate` as the `caddy` user: run as root, it creates `/var/log/caddy/monitor.log` owned by root, and the reload then fails because Caddy can't open it.
- **No X-Forwarded-For spoofing:** with no `trusted_proxies` configured, Caddy replaces any client-sent `X-Forwarded-For` with the real peer address. It also sets `X-Forwarded-Proto` and passes `Host` through by default.
- The app's `trustProxy` must trust only `127.0.0.1` and the compose network gateway `192.168.200.1` (configurable `TRUST_PROXY`), so `request.ip` is reliable for rate limiting.
- Vite emits hashed asset filenames. Fastify static serves `/assets/*` with `Cache-Control: public, max-age=31536000, immutable` and `index.html` with `no-cache`.

### 16.5 Migrations

- `drizzle-kit generate` during development produces SQL into `drizzle/`, committed with the schema change. Migrations are **forward-only**. Never edit an applied migration.
- They are applied automatically at startup (§2.4), inside Drizzle's migrator transaction.
- Before deploying a release with a migration, `deploy/backup.sh` runs a backup (the deploy procedure below includes it).

### 16.6 Deploy procedure (README)

```
ssh vps
cd /opt/projects-monitor && git pull
./deploy/backup.sh                      # pre-deploy backup
GIT_SHA=$(git rev-parse --short HEAD) docker compose build
docker compose up -d                    # migrations run on start
docker compose ps && curl -fsS https://monitor.igorjoz.com/healthz
```

First install:

1. clone to `/opt/projects-monitor`
2. `cp .env.example .env && chmod 600 .env`, then edit it
3. `mkdir data && sudo chown 10001:10001 data`
4. Caddy site: copy `deploy/caddy/monitor.igorjoz.com.caddy` to `/etc/caddy/monitor.caddy`, import it, validate and reload (§16.4)
5. `docker compose up -d`
6. `docker compose exec app node dist/server/cli.js admin:create --username igor`
7. Backup cron (`crontab -e`): `30 2 * * * /opt/projects-monitor/deploy/backup.sh >> /opt/projects-monitor/backup.log 2>&1`

### 16.7 Backups (WAL-safe)

- **Never copy `monitor.db` with `cp` while the app runs.** The WAL may hold committed data that hasn't been checkpointed yet.
- `cli backup` uses **better-sqlite3's online backup API** (`db.backup(dest)`). It produces a consistent snapshot while the app keeps writing. Then:
  - run `PRAGMA integrity_check` on the copy
  - gzip it to `/data/backups/monitor-YYYYMMDD-HHMM.db.gz`
  - tar `uploads/` to `/data/backups/uploads-YYYYMMDD-HHMM.tar.gz`
- The host cron runs `deploy/backup.sh` daily at 02:30. It calls `docker compose exec -T app node dist/server/cli.js backup`, prunes local backups older than 14 days (inside the container, because the files belong to uid 10001), and optionally copies `data/backups` off-site with `rclone` (`BACKUP_RCLONE_REMOTE`) or `rsync` (`BACKUP_RSYNC_TARGET`). Off-site copies matter, because backups on the same VPS don't survive losing the VPS.
- Expected size: tens of MB compressed. See §16.10.

### 16.8 Restore procedure (`deploy/RESTORE.md`)

1. `docker compose stop app`
2. Move the current files aside: `mv data/monitor.db* data/broken-$(date +%s)/`
3. `gunzip -c data/backups/monitor-…db.gz > data/monitor.db`. Make sure no `monitor.db-wal` or `-shm` remain.
4. `rm -rf data/uploads && tar -xzf data/backups/uploads-….tar.gz -C data/`
5. `chown -R 10001:10001 data`
6. `docker compose start app`. Migrations bring an older backup up to date.
7. Verify: `docker compose exec app node dist/server/cli.js db:check` (integrity_check plus row counts), `/healthz`, and log in.
8. The gap between the backup time and the restore becomes a `system_gap` automatically.

**Do a restore drill once at M12**, on a copy, and record the result in the README.

### 16.9 Health and self-recovery

- `GET /healthz` returns 200 `{status:'ok'}` when `SELECT 1` works **and** the last monitor tick is under 90 s old. Otherwise it returns 503 `{status:'degraded'}`. It is used by the Docker HEALTHCHECK.
- Docker's healthcheck only marks the container *unhealthy*; it doesn't restart it. Crashes restart through `restart: unless-stopped`. A hung but alive process is caught by:
  1. the external heartbeat stopping (if configured)
  2. the admin dashboard freshness warning
  3. an optional watchdog: if the monitor tick has been stale for 5 minutes, the process logs `fatal` and exits with code 1, letting Docker restart it. This is implemented in `system/health.ts` with a `setInterval` independent of node-cron.
- Unhandled rejections and uncaught exceptions are logged at `fatal` and the process exits with code 1. Docker restarts it, and startup recovery (§2.4) resumes state from the DB.

### 16.10 Resource and data estimates

Assumptions: 1 check per minute per project (1,440 per day). About 100–150 B per `checks` row including both indexes. Rollups are about 120 B per row. Bodies aren't downloaded, so about 5 KB of traffic per check (DNS + TLS handshake + headers).

| Projects | Checks/day | Raw rows (30 d) | Raw DB size | Rollups/year | Traffic/month | Peak concurrency |
|---|---|---|---|---|---|---|
| 10 | 14,400 | ~432k | **45–65 MB** | ~88k rows (~10 MB) | ~2 GB | ≤ 8 |
| 25 | 36,000 | ~1.08M | **110–160 MB** | ~219k rows (~25 MB) | ~5.5 GB | ≤ 8 |
| 50 | 72,000 | ~2.16M | **220–325 MB** | ~438k rows (~50 MB) | ~11 GB | ≤ 8 |

- **CPU:** negligible. 50 checks per minute is under 1 request per second. Argon2 costs about 50 ms per login.
- **RAM:** Node, Fastify and sharp idle at about 120–180 MB, with peaks up to about 250 MB during image processing. The compose limit is 512 MB.
- **Disk:** under 1 GB total at 50 projects, including 14 days of compressed backups.
- **Minimum VPS:** 1 vCPU / 1 GB RAM / 10 GB disk is enough even at 50 projects, with room for other sites.
- With 8 concurrent checks and a 10 s timeout, the worst case for 50 checks all timing out is about 63 s. That is acceptable, and the 15 s tick plus per-project `next_check_at` handles it without overlap. If more than 50 projects are ever needed, raise `MONITOR_CONCURRENCY`.

---

## 17. Technical risks

| # | Risk | Impact | Mitigation |
|---|---|---|---|
| R1 | Native modules (better-sqlite3, argon2, sharp) fail to install or build on the VPS architecture | Deploy blocked | Debian slim base. Build the image on the VPS itself (same arch). Check that prebuilds exist for `linux-x64`/`linux-arm64` in M0. |
| R2 | Event loop blocked (sharp, large JSON, sync DB queries over many rows) | Late checks, false "monitor offline" | sharp and argon2 are async (thread pool). Cap rows per query. Stats for 24 h process at most about 1,440 rows per project. Measure tick lag in `/api/admin/system`. |
| R3 | Unconsumed fetch bodies leak sockets/memory | Memory growth, crashes | `safeFetch` always cancels or consumes bodies. Per-request Agent closed after use. A test runs 1,000 checks and asserts heap/socket stability (rough). |
| R4 | False positives from the VPS's own network (DNS resolver hiccups, route issues) | Spurious alerts | Confirmation re-check (threshold 2). Configurable threshold per project. Error kinds visible. |
| R5 | Monitored app on the same VPS as the monitor | Server-wide outage not reported | Optional external heartbeat. Documented limitation (§9.5). |
| R6 | Fine-grained PAT expires (max 1 year) | GitHub data goes stale | Expiry header tracked. Dashboard warning 14 days ahead. Stale notices. |
| R7 | Visibility bug leaks private data | Privacy breach | Allow-list builder, strict schemas, response schemas, leakage-matrix tests, uniform 404s, separate DTO types. |
| R8 | SSRF via a monitored URL, favicon or redirect | Internal network probing | ip-guard, DNS pinning, re-validation on every hop, admin-only URL entry, `blocked_target` visible. |
| R9 | Simple Icons removes or renames brands in updates | Missing icon | Icons are copied into the DB at creation. Package updates never break existing technologies. |
| R10 | Clock skew or DST confusion | Wrong durations/buckets | All storage is UTC ms. Buckets are computed in UTC. Only display uses local time. NTP is assumed on the VPS. |
| R11 | Backups exist but don't restore | Data loss | Integrity check on every backup. Restore drill in M12. Off-site copy recommended. |
| R12 | DB file growth or fragmentation | Disk usage | Retention, incremental vacuum, WAL checkpoint, size shown in the System view. |
| R13 | CSP blocks inline styles needed by libraries | Broken charts/popovers | `style-src-attr 'unsafe-inline'` only (no `unsafe-inline` for scripts). Verify in M7/M10 in production mode. |
| R14 | Process crashes mid-transaction or mid-email | Inconsistent state or duplicate email | One transaction per check. Outbox marks the attempt before sending (at most one duplicate). |
| R15 | Scope creep toward a "real" monitoring SaaS | Never finishing | §1.3 and §22 are binding. New ideas go to §22. |

---

## 18. Roadmap: implementation stages

Each stage is small, mergeable, and leaves `main` working. The order follows dependencies:

```
M0 ─► M1 ─► M2 ─► M3 ─┬─► M4 ─► M5 ─► M6 ─► M7 ──┐
                      ├─► M8 (needs M3) ─────────┤
                      └─► M9 (needs M3 + M4) ────┼─► M10 ─► M11 ─► M12 ─► M13
```

M8 and M9 can be done in either order after their prerequisites. A **private early deployment** (M12 subset: Docker + Caddy + backups) MAY happen right after M7, so real monitoring data accumulates while the public parts are built. This is recommended.

| Stage | Name | Scope |
|---|---|---|
| **M0** | Scaffold | Single package, TS configs, Biome, Vitest (2 projects), Fastify `buildApp` + `/healthz`, Vite + React + Tailwind 4 + shadcn/ui init, Geist fonts, theme tokens from DESIGN.md, theme toggle, SPA fallback, dev proxy, `.env.example`, `AGENTS.md` (pointer to ROADMAP/DESIGN plus rules: semantic tokens only, no new deps without justification, run typecheck/lint/test). |
| **M1** | Config & database | Zod env config, DB client with pragmas, the full Drizzle schema (§4) and first migration, technology seed, migrations at startup, `app_kv`, CLI skeleton (`db:check`), job runner skeleton (no jobs yet), pino logger with redaction, error envelope. |
| **M2** | Authentication & security baseline | Argon2id, CLI `admin:create` / `admin:reset-password` / `sessions:revoke`, session module, login/logout/session/password routes, CSRF + Origin checks, rate limits, helmet/CSP, `requireAdmin` on the `/api/admin` prefix, Login page, AdminLayout shell with route guard. |
| **M3** | Projects, stages, technologies | Admin project CRUD API (no GitHub/logo/monitoring logic yet), slug generation, stage handling and archive, technologies CRUD + Simple Icons search, Project Editor (Basics, Stack, Stage sections), Admin Dashboard grid with basic cards, delete confirmation. |
| **M4** | Safe outbound HTTP | `ip-guard`, `safe-fetch` (DNS pinning, redirect validation, deadlines, body limits), `classify`, comprehensive unit and integration tests. No UI. |
| **M5** | Monitoring engine | `monitor_state`, scheduler tick with semaphore and in-flight set, `runCheck`, state machine, checks persistence, pause/resume/archive/URL-change semantics, system gap detection, `last_tick_at`, manual "Check now", monitoring section in the editor, status badges on admin cards, monitor freshness indicator. |
| **M6** | Incidents & notifications | Incident open/update/resolve, outbox, Nodemailer mailer, templates, backoff/retry, late-down cancellation, test email endpoint, Incidents page (active/resolved, notification status, retry), active incidents on the dashboard. |
| **M7** | Statistics, history, retention | Uptime math, hourly rollups and catch-up, retention job, response-time series, Project Details page (UptimeBar, ResponseTimeChart, stats, incident list, monitoring settings summary), `rollups:rebuild` CLI. |
| **M8** | GitHub integration | Octokit client with ETags, sync job, error mapping, token status/expiry, repo picker, name/description override and reset, GitHub section in the editor, GitHub panel on details, last-commit info on cards, stale notices. |
| **M9** | Logos | Upload pipeline (sharp), favicon discovery, ICO handling, `files` storage, the access-checked `/api/logos/:id`, `LogoAvatar` with initials fallback, logo section in the editor. |
| **M10** | Visibility & public dashboard | Visibility flags API, `public-dto` builder, all `/api/public/*` routes, response schemas, public stats, Public Dashboard (hero, stats, filters, bento grid), Public Project page, editor Visibility section with live preview and warnings, leakage-matrix tests. |
| **M11** | Admin dashboard completion | Summary stats, recent GitHub activity, table view, search/filter/sort (server-side), quick edit popover, Technologies page, System page (jobs, gaps, DB size, GitHub token, SMTP test). |
| **M12** | Deployment & operations | Dockerfile, compose, Caddy site file, `backup` CLI + `deploy/backup.sh` + cron, RESTORE.md + drill, heartbeat job, watchdog, README (install, deploy, recover, same-VPS limitation), optional GitHub Actions CI. |
| **M13** | Hardening & MVP sign-off | Security checklist (§20), accessibility pass (keyboard, contrast, screen reader labels), mobile pass, performance check (bundle size, tick lag), copy review, fix list, tag `v1.0.0`. |

---

## 19. Acceptance criteria per stage

The baseline applies to every stage: `npm run typecheck`, `npm run lint` and `npm test` pass. No secrets in the repo. ROADMAP/DESIGN are updated if a decision changed.

### M0: Scaffold
- [ ] `npm run dev` serves the SPA on Vite with `/api` proxied. `curl localhost:3000/healthz` returns `200`.
- [x] `npm run build && npm start` serves the built SPA from Fastify, and deep links (`/admin/x`) return `index.html`.
- [ ] Dark/Light/System toggle works, persists in `localStorage`, and doesn't flash the wrong theme on reload.
- [x] Geist and Geist Mono load from our own origin. DevTools network shows no third-party requests.
- [ ] Semantic color tokens from DESIGN.md exist in `globals.css`. A sample page shows every token in both themes.
- [x] `AGENTS.md` exists.

### M1: Config & database
- [x] The app refuses to start with an invalid or missing `APP_ORIGIN` and prints a helpful error that contains no secret values.
- [x] A fresh start creates `monitor.db` with WAL (`PRAGMA journal_mode` → `wal`) and `auto_vacuum=2`, and applies all migrations. A restart is a no-op.
- [x] The technology seed is present and idempotent.
- [x] `cli db:check` prints the integrity result and table counts.
- [x] Logs are JSON, and a test confirms that redaction of `cookie`/`authorization`/`password` works.

### M2: Authentication
- [x] `cli admin:create` works once and refuses a second time. The password is never accepted as an argument.
- [x] Login sets `__Host-pm_session` with HttpOnly, Secure, SameSite=Strict (in production mode). The DB stores only the hash.
- [x] Wrong credentials return a generic 401. The 6th failure within 15 min from one IP returns 429 with `Retry-After`.
- [x] All `/api/admin/*` routes return 401 without a session (automated route enumeration test).
- [x] A mutation without a correct `X-CSRF-Token` or with a foreign `Origin` returns 403.
- [x] Sessions expire (idle and absolute) in tests with an injected clock. Logout and `sessions:revoke` invalidate them.
- [x] Response headers include the CSP and the other helmet headers.
- [ ] The Login page matches DESIGN.md. After login it redirects to `/admin`, and a deep link survives via `?next=` (same-origin paths only).

### M3: Projects
- [x] A project can be created with only a URL, only a repo (owner/repo stored, sync comes in M8), or only a name. At least one of these is required.
- [x] Edit, archive (stage `archived`) and delete (with typed confirmation) work. Delete cascades.
- [x] New projects are private (`is_public = false`).
- [x] Technologies: seed list, search Simple Icons, create a custom one with or without an icon, assign several to a project in order.
- [x] The admin dashboard lists projects as cards with stage and stack.

### M4: Safe outbound HTTP
- [x] Unit tests cover every range in §8.2, including IPv4-mapped IPv6 and numeric host forms.
- [x] A redirect to a private IP is blocked at that hop. More than 5 redirects returns `too_many_redirects`.
- [x] A DNS rebinding test passes: the connection uses the vetted address.
- [x] Timeout, DNS, TLS (self-signed fixture), refused and reset are classified correctly.
- [x] `maxBodyBytes` is enforced. With `0`, the body is cancelled. No open handles remain after the tests (Vitest `--detect-open-handles`-style check or a socket count).

### M5: Monitoring engine
- [x] A project with a URL gets checked about every 60 s. Checks are stored with status, ms, outcome and error kind.
- [x] A single failure followed by success creates no incident, and the status never shows `down`.
- [x] Two consecutive failures switch the status to `down` about 20 s after the first failure.
- [x] Slow responses (above the threshold twice) result in `degraded`.
- [x] No overlapping checks of the same project. Concurrency never exceeds `MONITOR_CONCURRENCY` (tested).
- [x] Pause → `paused` (no checks). Resume → `pending` → result. A project with no URL → `not_monitored`.
- [x] "Check now" returns the result inline and is throttled.
- [x] After a container restart, a system gap is recorded when downtime exceeds 120 s, and checks resume with jitter.

### M6: Incidents & notifications
- [x] A confirmed outage creates exactly one incident, back-dated to the first failure, and exactly one `down` email.
- [x] Recovery resolves the incident and sends exactly one `recovered` email with the duration.
- [x] Killing the process between confirmation and send, then restarting, results in at most one `down` email in total. No duplicate rows are created.
- [x] With SMTP down, retries follow the backoff. After 6 attempts the notification is `failed`, visible in Incidents, and retryable.
- [ ] The test email endpoint works and reports sanitised errors.
- [ ] The Incidents page lists active and resolved incidents with cause, start, end, duration and notification status.

### M7: Statistics & retention
- [x] Uptime for 24 h / 7 d / 30 d matches hand-computed fixtures, including gaps, pauses and partial coverage. No data returns `null` ("No data"), never 100%.
- [ ] Uptime bars render 48 / 56 / 30 segments with the correct states, including no-data and monitor-offline.
- [ ] The response-time chart shows avg (with min/max band or p95) and the threshold line. Summary: last, avg, min, max.
- [x] The UI labels the metric "HTTP response time" with the explanatory hint.
- [x] Rollups catch up after downtime. `rollups:rebuild` reproduces identical values.
- [x] Retention deletes raw checks older than 30 days in batches. Rollups and incidents remain.

### M8: GitHub
- [x] With a valid token, name, description, visibility, default branch and the latest commit (SHA, date, message, author, URL) are stored. Sync runs every 15 min, plus manually.
- [x] Overrides survive syncs. "Reset to GitHub value" restores the fetched value.
- [x] Unchanged repos return 304 (verified through a stub), and the request counts as success.
- [x] 401, 404, 409, 422 and rate-limit responses map to clear UI messages. The last good data is kept, with a stale notice.
- [x] The token expiry warning appears when expiry is within 14 days (stubbed header).
- [ ] The repo picker lists repos accessible to the token. Manual entry and pasting a URL work.
- [ ] Relative commit time is computed client-side and updates without a reload.

### M9: Logos
- [x] Upload PNG/JPEG/WebP/GIF/SVG up to 1 MiB → stored as 256 px WebP. Anything else, or larger, → a clear error.
- [x] An SVG containing `<script>` is rasterised. The served file is WebP.
- [x] Favicon auto-fetch works for a site with an `apple-touch-icon`, a site with only `/favicon.ico`, and an SVG icon. It goes through `safeFetch` (SSRF-safe).
- [x] Initials fallback renders deterministically.
- [x] A private project's logo URL returns 404 without a session and 200 with one. No uploads directory is reachable statically.

### M10: Visibility & public dashboard
- [x] With no public projects, `/` shows the hero and an empty state, and the stats show zero. No private data appears anywhere in the network responses.
- [x] Each `show_*` flag hides its field in `/api/public/*` responses (leakage-matrix test) and in the UI.
- [x] Private-repo rules: the repo link can't be enabled. The commit message needs an explicit toggle with a warning. Commit time is allowed.
- [x] Unknown and private slugs return an identical 404 on all public routes.
- [x] Public stats are unaffected by private projects (test).
- [x] The editor's live preview matches the public card exactly. It uses the same server builder.
- [x] Filters by stage and technology work and are reflected in the URL query.
- [x] Footer: "Designed & developed by Igor Józefowicz" with a link to igorjoz.com. There is a discreet sign-in link.

### M11: Admin dashboard
- [x] Summary stats (operational/degraded/down/not monitored), active incidents, recent GitHub activity, and monitor freshness, which shows a warning when the last tick is over 90 s old.
- [x] Grid and table views, search by name/slug/repo, filters (stage, status, visibility, tech), sorting (name, status, last commit, uptime 30 d, created).
- [x] Quick edit (stage, public toggle, pause/resume) works without leaving the dashboard.
- [x] The System page shows jobs, gaps, DB size, GitHub token status and SMTP test.

### M12: Deployment
- [ ] `docker compose up -d` on a clean VPS, following the README, yields a working HTTPS site at `monitor.igorjoz.com` with an A+-grade TLS configuration (HSTS present).
- [ ] The container restarts after `reboot` and after `kill -9` of the node process. Monitoring resumes and the gap is recorded.
- [ ] `deploy/backup.sh` produces a DB backup and an uploads archive. The integrity check passes. Local copies older than 14 days are pruned.
- [ ] The restore drill was performed and recorded, and the restored instance works.
- [ ] Log size is bounded (driver options verified).
- [ ] With `HEARTBEAT_URL` set, pings arrive about every 60 s and stop when the monitor loop is stale.

### M13: Hardening
- [ ] The security checklist in §20 is fully ticked.
- [ ] Keyboard-only navigation works for all flows. Focus is visible. Contrast is AA in both themes. Status is distinguishable in grayscale.
- [ ] Mobile (360 px) layouts of all views are polished, with no horizontal scroll.
- [ ] The public page JS bundle (gzip) is under 200 KB, excluding lazily loaded admin chunks.
- [ ] A Lighthouse run is **not** required, and isn't part of the product.

---

## 20. MVP definition of done

The MVP is done when **all** of the following are true:

**Functional**
- [ ] Igor can log in at `/admin`, add projects (URL only, repo only, or both), edit, archive and delete them.
- [ ] Every monitored URL is checked about every 60 s. Statuses (Operational, Degraded, Down, Pending, Paused, Not monitored) are correct and confirmed by a re-check.
- [ ] Incidents are recorded with cause, start, end and duration. Down and recovered emails arrive once per incident, and failures are retried and visible.
- [ ] 24 h / 7 d / 30 d uptime is shown with coverage. Gaps, pauses and monitor downtime aren't counted as uptime.
- [ ] The response-time chart and stats (last/avg/min/max) exist, with a configurable degraded threshold.
- [ ] GitHub data (name, description, visibility, default branch, last commit SHA/date/message/author/link, last sync) syncs every 15 min and on demand. Overrides persist and can be reset. Failures keep stale data with a notice.
- [ ] Logos: favicon auto-fetch, upload and initials fallback all work.
- [ ] Technology stack with Simple Icons logos and custom technologies.
- [ ] The public dashboard at `/` shows only public projects and only enabled fields, with stats, filters, theme toggle, sign-in link and footer.
- [ ] Admin dashboard (grid and table, search/filter/sort, summary, incidents, activity), Project Details, Editor with live preview, Incidents, and Login match DESIGN.md.

**Security & privacy**
- [ ] All visibility rules are enforced on the backend. The leakage-matrix test passes. Private data isn't reachable by id, slug, logo URL, history or stats.
- [ ] Argon2id, hashed server-side sessions, `__Host-` cookie with HttpOnly/Secure/SameSite=Strict, CSRF token + Origin check, login rate limiting, CLI-only bootstrap and recovery.
- [ ] SSRF protection covers private/reserved IPs, IPv6/mapped forms, DNS rebinding (pinned connections) and every redirect hop. Timeouts and size limits are in place.
- [ ] No secrets in the repo, logs, API responses or frontend bundle (`grep` the built `dist/web` for `GITHUB_TOKEN` values and `SMTP_PASS`).
- [ ] CSP and security headers are present. HSTS is set via Caddy.

**Operations**
- [ ] Runs from Docker Compose behind Caddy with HTTPS at `monitor.igorjoz.com`. Survives reboots and crashes. Migrations run automatically.
- [ ] Daily WAL-safe backups of the DB and uploads with pruning. The restore procedure is documented and was tested once.
- [ ] Health check, bounded logs, retention and rollups are running.
- [ ] The README documents install, deploy, backup/restore, admin recovery, PAT setup (minimal permissions), SMTP configuration, the optional heartbeat, and the same-VPS limitation.

**Quality**
- [ ] `typecheck`, `lint` and `test` pass. Critical modules (monitoring, auth, lib, public-dto) have at least 90% line coverage.
- [ ] Responsive and accessible (keyboard, AA contrast, non-color status cues), with a polished mobile layout.

---

## 21. Proposed simplifications

These simplify implementation **without losing any required functionality**.

| # | Simplification | Why it's safe |
|---|---|---|
| S1 | **Archiving = stage `archived`.** No separate `archived_at` flag. Archiving also pauses monitoring. | The brief lists both "archive" and an "Archived" stage. One concept avoids contradictory states (e.g. archived but in production). Archived public projects remain in the portfolio, filterable by stage. |
| S2 | **One URL per project.** The monitor config lives on `projects`. There is no `monitors` table. | The brief describes one app URL per project. A 1:1 runtime `monitor_state` table still keeps config separate from volatile state. |
| S3 | **A custom session module** instead of `@fastify/session`. | It would need a custom SQLite store anyway. About 100 audited lines gives hashed tokens, dual expiry, revoke-all and the CSRF token. |
| S4 | **CLI-only admin bootstrap and recovery.** No setup wizard and no email reset. | It removes a whole class of takeover bugs. The VPS owner already has shell access. |
| S5 | **Response bodies aren't downloaded** when monitoring (cancelled after headers). | The requirement is HTTP availability and response time, not content checks. It cuts traffic by about 90% and avoids memory issues. |
| S6 | **Only hourly rollups** (no daily). | 30 d from hourly rollups is 720 rows per project, which is trivial for SQLite. One aggregation level means one code path. |
| S7 | **Simple Icons resolved on the server and stored in the DB.** | It avoids shipping the multi-MB icon package to browsers, and icons survive package updates. |
| S8 | **In-memory rate limiting and throttles.** | Single process. Losing counters on restart is harmless. |
| S9 | **No incidents or emails for "degraded".** | The brief asks for emails on confirmed outage and recovery only. Degraded is visible in the UI and the bars. |
| S10 | **Host Caddy** rather than a proxy container. | The VPS already runs Caddy for igorjoz.com and other sites. One fewer container, and Caddy issues and renews certificates automatically. |
| S11 | **Fixed segment counts and UTC buckets.** | Simple, deterministic and cacheable. Local-time day boundaries would add DST edge cases for little value. |
| S12 | **No WebSockets/SSE.** Polling every 30–60 s. | Data changes on a 60 s cadence anyway, and polling is simpler and more robust behind a reverse proxy. |

---

## 22. Future ideas (out of MVP scope)

These are recorded for later consideration. **Do not** build abstractions for them now.

- Second-location monitoring (a tiny probe on another host reporting to the main instance), which would also solve the same-VPS limitation properly.
- Keyword or content assertions, custom expected status codes, request headers or auth for checks.
- TLS certificate expiry warnings (days until expiry).
- Degraded-performance alerts, per-project alert muting and maintenance windows.
- Other notification channels: Telegram, Discord, ntfy, webhooks.
- A public status page per project (`/status/:slug`) and an RSS feed of incidents.
- Embeddable status badges (SVG) for READMEs.
- GitHub: open PRs/issues counts, release tags, a commit activity sparkline, languages auto-suggesting the stack.
- Deployment tracking via webhooks (explicitly distinct from commits).
- Project screenshots or OG images for portfolio cards.
- Polish language version of the public dashboard (igorjoz.com is Polish-first).
- Data export (CSV/JSON) and a read-only API token.
- Passkeys/WebAuthn for admin login, and TOTP 2FA.
- Lighthouse/Core Web Vitals snapshots (explicitly excluded from MVP).
