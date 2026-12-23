// Operations CLI (ROADMAP §6.1, §6.2, §16.7). Run: node dist/server/cli.js <command>
import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import { Writable } from 'node:stream';
import { eq } from 'drizzle-orm';
import { PASSWORD_MAX, PASSWORD_MIN } from '../shared/schemas/auth.js';
import { hashPassword } from './auth/password.js';
import { SessionStore } from './auth/sessions.js';
import { ConfigError, loadConfig } from './config.js';
import { openDatabase } from './db/client.js';
import { runMigrations } from './db/migrate.js';
import { adminUsers } from './db/schema.js';
import { zlib } from './lib/zlib.js';
import { rebuildRollups } from './modules/monitoring/rollup.js';
import { countRows } from './modules/system/retention.js';

const USAGE = `Usage: cli <command> [options]

Commands:
  admin:create --username <name> [--password-stdin]   Create the admin account (once)
  admin:reset-password --username <name> [--password-stdin]
                                                       Set a new password and revoke all sessions
  sessions:revoke                                      Revoke all sessions
  backup [--out <dir>]                                 WAL-safe online backup of the DB (+ uploads archive)
  db:check                                             Integrity check and row counts
  rollups:rebuild [--days 30]                          Recompute hourly rollups
`;

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
}
const flag = (name: string) => process.argv.includes(`--${name}`);

async function readPassword(prompt: string): Promise<string> {
  if (flag('password-stdin')) {
    const chunks: Buffer[] = [];
    for await (const c of process.stdin) chunks.push(c as Buffer);
    return Buffer.concat(chunks)
      .toString('utf8')
      .replace(/\r?\n$/, '');
  }
  if (!process.stdin.isTTY) throw new Error('No TTY: use --password-stdin to pipe the password.');
  let muted = false;
  const out = new Writable({
    write(chunk, _enc, cb) {
      if (!muted) process.stdout.write(chunk);
      cb();
    },
  });
  const rl = readline.createInterface({ input: process.stdin, output: out, terminal: true });
  const ask = (q: string) =>
    new Promise<string>((resolve) => {
      process.stdout.write(q);
      muted = true;
      rl.question('', (a) => {
        muted = false;
        process.stdout.write('\n');
        resolve(a);
      });
    });
  const a = await ask(prompt);
  const b = await ask('Repeat password: ');
  rl.close();
  if (a !== b) throw new Error('Passwords do not match.');
  return a;
}

function validatePassword(pw: string) {
  if (pw.length < PASSWORD_MIN) throw new Error(`Password must be at least ${PASSWORD_MIN} characters.`);
  if (pw.length > PASSWORD_MAX) throw new Error(`Password must be at most ${PASSWORD_MAX} characters.`);
}

function stamp(d = new Date()) {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getUTCFullYear()}${p(d.getUTCMonth() + 1)}${p(d.getUTCDate())}-${p(d.getUTCHours())}${p(d.getUTCMinutes())}`;
}

async function main() {
  const cmd = process.argv[2];
  if (!cmd || cmd === '--help' || cmd === 'help') {
    console.log(USAGE);
    return;
  }
  const config = loadConfig();
  const handle = openDatabase(config.dbPath);
  runMigrations(handle.db, Date.now());
  const { db, sqlite } = handle;
  try {
    switch (cmd) {
      case 'admin:create': {
        const username = arg('username')?.trim().toLowerCase();
        if (!username) throw new Error('--username is required.');
        if (db.select({ id: adminUsers.id }).from(adminUsers).limit(1).get()) {
          throw new Error('An admin account already exists. Use admin:reset-password instead.');
        }
        const pw = await readPassword('Password: ');
        validatePassword(pw);
        const now = Date.now();
        db.insert(adminUsers)
          .values({ username, passwordHash: await hashPassword(pw), passwordChangedAt: now, createdAt: now })
          .run();
        console.log(`Admin account "${username}" created.`);
        break;
      }
      case 'admin:reset-password': {
        const username = arg('username')?.trim().toLowerCase();
        if (!username) throw new Error('--username is required.');
        const user = db.select().from(adminUsers).where(eq(adminUsers.username, username)).get();
        if (!user) throw new Error(`No admin account "${username}".`);
        const pw = await readPassword('New password: ');
        validatePassword(pw);
        db.update(adminUsers)
          .set({ passwordHash: await hashPassword(pw), passwordChangedAt: Date.now() })
          .where(eq(adminUsers.id, user.id))
          .run();
        const revoked = new SessionStore(db, config.session).revokeAllForUser(user.id);
        console.log(`Password updated. ${revoked} session(s) revoked.`);
        break;
      }
      case 'sessions:revoke': {
        const n = new SessionStore(db, config.session).revokeAll();
        console.log(`${n} session(s) revoked.`);
        break;
      }
      case 'backup': {
        const outDir = path.resolve(arg('out') ?? config.backupsDir);
        fs.mkdirSync(outDir, { recursive: true });
        const name = `monitor-${stamp()}`;
        const tmp = path.join(outDir, `${name}.db`);
        // Online backup API: consistent snapshot while the app keeps writing (WAL-safe).
        await sqlite.backup(tmp);
        const check = openDatabase(tmp);
        const result = check.sqlite.pragma('integrity_check', { simple: true });
        check.close();
        for (const suffix of ['-wal', '-shm']) fs.rmSync(`${tmp}${suffix}`, { force: true });
        if (result !== 'ok') throw new Error(`Backup failed integrity check: ${String(result)}`);
        await zlib.gzipFile(tmp, `${tmp}.gz`);
        fs.rmSync(tmp);
        console.log(`Database backup: ${tmp}.gz`);
        const uploads = config.uploadsDir;
        if (fs.existsSync(uploads)) {
          const archive = path.join(outDir, `uploads-${stamp()}.tar.gz`);
          await zlib.tarGz(uploads, archive);
          console.log(`Uploads archive: ${archive}`);
        }
        break;
      }
      case 'db:check': {
        const result = sqlite.pragma('integrity_check', { simple: true });
        console.log(`integrity_check: ${String(result)}`);
        for (const t of [
          'projects',
          'checks',
          'check_rollups_hourly',
          'incidents',
          'notifications',
          'sessions',
        ]) {
          console.log(`${t.padEnd(24)} ${countRows(sqlite, t)}`);
        }
        if (result !== 'ok') process.exitCode = 2;
        break;
      }
      case 'rollups:rebuild': {
        const days = Number(arg('days') ?? 30);
        if (!Number.isFinite(days) || days <= 0 || days > 30) throw new Error('--days must be 1..30');
        const n = rebuildRollups(db, Date.now(), days);
        console.log(`${n} hourly rollup(s) written.`);
        break;
      }
      default:
        console.error(`Unknown command: ${cmd}\n\n${USAGE}`);
        process.exitCode = 1;
    }
  } finally {
    handle.close();
  }
}

main().catch((err) => {
  console.error(err instanceof ConfigError ? err.message : `Error: ${err.message}`);
  process.exit(1);
});
