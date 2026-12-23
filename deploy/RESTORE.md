# Restore procedure

Run from the deployment directory (`/opt/projects-monitor`). See ROADMAP §16.8.

1. Stop the app: `docker compose stop app`
2. Move the current files aside:
   ```bash
   mkdir -p data/broken-$(date +%s) && sudo mv data/monitor.db* data/broken-*/
   ```
3. Restore the database, and make sure no `monitor.db-wal` or `monitor.db-shm` remain:
   ```bash
   gunzip -c data/backups/monitor-YYYYMMDD-HHMM.db.gz | sudo tee data/monitor.db > /dev/null
   ls data/monitor.db*
   ```
4. Restore uploads:
   ```bash
   sudo rm -rf data/uploads && sudo tar -xzf data/backups/uploads-YYYYMMDD-HHMM.tar.gz -C data/
   ```
5. Fix ownership: `sudo chown -R 10001:10001 data`
6. Start the app: `docker compose start app`. Migrations bring an older backup up to date.
7. Verify:
   ```bash
   docker compose exec app node dist/server/cli.js db:check
   curl -fsS https://monitor.igorjoz.com/healthz
   ```
   Then sign in.
8. The gap between the backup time and the restore is recorded as a `system_gap` automatically.

## Restore drill log

| Date | Backup used | Result |
|---|---|---|
| – | – | Not done yet (M12 acceptance item). |
