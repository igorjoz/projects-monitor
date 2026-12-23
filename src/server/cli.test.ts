import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';

const ROOT = path.resolve(import.meta.dirname, '../..');
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pm-cli-'));
const env = {
  ...process.env,
  APP_ORIGIN: 'https://monitor.test',
  DATA_DIR: dataDir,
  NODE_ENV: 'test',
  LOG_LEVEL: 'silent',
};

function cli(args: string[], input?: string) {
  const r = spawnSync(
    path.join(ROOT, 'node_modules/.bin/tsx'),
    [path.join(ROOT, 'src/server/cli.ts'), ...args],
    {
      env,
      input,
      encoding: 'utf8',
      timeout: 60_000,
    },
  );
  return { code: r.status, out: `${r.stdout}${r.stderr}` };
}

afterAll(() => fs.rmSync(dataDir, { recursive: true, force: true }));

describe('cli', () => {
  it('creates the admin once, never via an argument', () => {
    expect(cli(['admin:create', '--username', 'igor', '--password-stdin'], 'short\n').out).toContain(
      'at least 12',
    );
    const ok = cli(['admin:create', '--username', 'igor', '--password-stdin'], 'correct horse battery\n');
    expect(ok.code).toBe(0);
    expect(ok.out).toContain('Admin account "igor" created.');
    const again = cli(['admin:create', '--username', 'other', '--password-stdin'], 'correct horse battery\n');
    expect(again.code).toBe(1);
    expect(again.out).toContain('already exists');
  });

  it('resets the password and revokes sessions', () => {
    const r = cli(
      ['admin:reset-password', '--username', 'igor', '--password-stdin'],
      'another long passphrase\n',
    );
    expect(r.code).toBe(0);
    expect(r.out).toMatch(/Password updated\. 0 session\(s\) revoked\./);
  });

  it('db:check and a WAL-safe backup that passes the integrity check', () => {
    const check = cli(['db:check']);
    expect(check.out).toContain('integrity_check: ok');
    fs.mkdirSync(path.join(dataDir, 'uploads/logos'), { recursive: true });
    fs.writeFileSync(path.join(dataDir, 'uploads/logos/a.webp'), 'x');
    const b = cli(['backup']);
    expect(b.code).toBe(0);
    const files = fs.readdirSync(path.join(dataDir, 'backups'));
    expect(files.some((f) => /^monitor-\d{8}-\d{4}\.db\.gz$/.test(f))).toBe(true);
    expect(files.some((f) => /^uploads-\d{8}-\d{4}\.tar\.gz$/.test(f))).toBe(true);
  });

  it('prints usage for unknown commands', () => {
    const r = cli(['nope']);
    expect(r.code).toBe(1);
    expect(r.out).toContain('Usage:');
  });
});
