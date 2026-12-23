# projects-monitor

A small self-hosted dashboard for my software projects. It combines project status, an uptime monitor, GitHub
activity and a living portfolio, and is planned to run at `monitor.igorjoz.com`.

- **ROADMAP.md**: the implementation spec (architecture, data model, API, milestones).
- **DESIGN.md**: the visual spec.
- **AGENTS.md**: rules for coding agents.

Status: milestones **M0–M7** are implemented: scaffold, config/DB, auth, projects, SSRF-safe fetch, monitoring
engine, incidents/email alerts, and statistics/retention. GitHub sync, logos, the public dashboard and deployment
files come next (M8–M12).

## Requirements

- Node.js ≥ 22.12 (Node 24 LTS is the deployment target)
- A C/C++ toolchain is only needed if prebuilt binaries for `better-sqlite3`, `argon2` or `sharp` are unavailable.

## Quick start (development)

```bash
npm ci

export APP_ORIGIN=http://localhost:5173 DATA_DIR=./data NODE_ENV=development
npm run cli -- admin:create --username admin      # prompts for a password (min. 12 characters)
npm run dev                                       # Fastify on :3000 + Vite on :5173 (proxying /api)
```

Open <http://localhost:5173/admin> and sign in.

To run the production build locally:

```bash
npm run build
APP_ORIGIN=http://localhost:3000 DATA_DIR=./data NODE_ENV=development npm start
```

## Scripts

| Script | Purpose |
|---|---|
| `npm run dev` | API (tsx watch) and Vite dev server together |
| `npm run build` | Build the SPA to `dist/web` and compile the server to `dist/server` |
| `npm start` | Run the built server (serves the API and SPA) |
| `npm run typecheck` / `lint` / `test` | Type checks, Biome, Vitest (server + web projects) |
| `npm run db:generate` | Generate a migration after changing `src/server/db/schema.ts` |
| `npm run cli -- <command>` | Admin CLI (below) |

## Admin CLI

```
admin:create --username <name> [--password-stdin]           create the admin account (once)
admin:reset-password --username <name> [--password-stdin]   new password, revokes all sessions
sessions:revoke                                             sign out everywhere
backup [--out <dir>]                                        online SQLite backup + uploads archive
db:check                                                    integrity check and table counts
rollups:rebuild                                             recompute hourly statistics from raw checks
```

In production, run it inside the container: `docker compose exec app node dist/server/cli.js <command>`.

## Deployment

Production runs on the VPS with Docker Compose behind the host **Caddy**, at `https://monitor.igorjoz.com`
(ROADMAP §16). A wildcard `*.igorjoz.com` DNS record already points every subdomain at the VPS.

```
Internet ──443──► Caddy (host, automatic HTTPS) ──► 127.0.0.1:3200 ──► app container :3000
```

| File | Purpose |
|---|---|
| `Dockerfile`, `docker-compose.yml` | Image and service (loopback port 3200, `./data` → `/data`, fixed network `192.168.200.0/29`) |
| `deploy/caddy/monitor.igorjoz.com.caddy` | Caddy site, installed as `/etc/caddy/monitor.caddy` |
| `deploy/backup.sh` | Daily backup + 14-day pruning + optional off-site copy |
| `deploy/RESTORE.md` | Restore procedure and drill log |

### First install

```bash
sudo mkdir -p /opt/projects-monitor && sudo chown "$USER" /opt/projects-monitor
git clone <repo> /opt/projects-monitor && cd /opt/projects-monitor
cp .env.example .env && chmod 600 .env       # set APP_ORIGIN, SMTP_*, GITHUB_TOKEN, HEARTBEAT_URL…
mkdir data && sudo chown 10001:10001 data

GIT_SHA=$(git rev-parse --short HEAD) docker compose up -d --build
docker compose exec app node dist/server/cli.js admin:create --username igor

sudo cp deploy/caddy/monitor.igorjoz.com.caddy /etc/caddy/monitor.caddy
echo 'import /etc/caddy/monitor.caddy' | sudo tee -a /etc/caddy/Caddyfile
sudo -u caddy caddy validate --config /etc/caddy/Caddyfile && sudo systemctl reload caddy
curl -fsS https://monitor.igorjoz.com/healthz

crontab -e   # 30 2 * * * /opt/projects-monitor/deploy/backup.sh >> /opt/projects-monitor/backup.log 2>&1
```

`TRUST_PROXY` must stay `127.0.0.1,192.168.200.1`: Caddy's requests reach the container from the compose network
gateway, and login rate limiting depends on reading the client IP correctly.

### Update

```bash
cd /opt/projects-monitor && git pull
./deploy/backup.sh                                     # pre-deploy backup
GIT_SHA=$(git rev-parse --short HEAD) docker compose up -d --build   # migrations run on start
docker compose ps && curl -fsS https://monitor.igorjoz.com/healthz
```

## Configuration

All settings are environment variables, validated at startup. See `.env.example` and ROADMAP §2.5.
Email alerts need `SMTP_HOST`, `MAIL_FROM` and `ALERT_TO`. Without SMTP, notifications are recorded as *skipped*.

## Known limitation: monitoring from the same VPS

The monitor cannot alert you about a full outage of its own server (power, kernel, network, Docker). The same goes
for projects hosted on that server when the whole machine is down. To cover this, set `HEARTBEAT_URL` to an
external dead-man's switch (for example a healthchecks.io check). The app pings it every minute while the monitor
loop is healthy, so if the pings stop, that service alerts you. Monitor downtime is also recorded as *monitor
offline* and excluded from uptime figures.

## License

MIT
