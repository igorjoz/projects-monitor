#!/usr/bin/env bash
# Daily backup (ROADMAP §16.7). Host cron, e.g.:
#   30 2 * * * /opt/projects-monitor/deploy/backup.sh >> /opt/projects-monitor/backup.log 2>&1
#
# Optional off-site copy (set in the crontab line or the environment):
#   BACKUP_RCLONE_REMOTE=remote:projects-monitor   copies data/backups with rclone
#   BACKUP_RSYNC_TARGET=user@host:/backups/monitor copies data/backups with rsync
#   BACKUP_RETENTION_DAYS=14                       local retention (default 14)
set -euo pipefail

cd "$(dirname "$0")/.."
retention="${BACKUP_RETENTION_DAYS:-14}"

echo "[$(date -u +%FT%TZ)] backup start"

# WAL-safe online backup + integrity check + uploads archive, inside the container.
docker compose exec -T app node dist/server/cli.js backup

# Prune inside the container: the files belong to the app user (uid 10001).
docker compose exec -T app find /data/backups -maxdepth 1 -type f \
  \( -name 'monitor-*.db.gz' -o -name 'uploads-*.tar.gz' \) -mtime +"$retention" -print -delete

if [[ -n "${BACKUP_RCLONE_REMOTE:-}" ]]; then
  rclone copy data/backups "$BACKUP_RCLONE_REMOTE"
fi
if [[ -n "${BACKUP_RSYNC_TARGET:-}" ]]; then
  rsync -a data/backups/ "$BACKUP_RSYNC_TARGET"
fi

echo "[$(date -u +%FT%TZ)] backup done"
