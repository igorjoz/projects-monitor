import { eq } from 'drizzle-orm';
import type { Db } from '../db/client.js';
import { appKv } from '../db/schema.js';

export const KV = {
  lastTickAt: 'last_tick_at',
  githubTokenExpiresAt: 'github_token_expires_at',
  githubRateLimitResetAt: 'github_rate_limit_reset_at',
  githubLastAuthErrorAt: 'github_last_auth_error_at',
  lastRolledHour: 'last_rolled_hour',
} as const;

export function getKv(db: Db, key: string): string | null {
  return db.select({ value: appKv.value }).from(appKv).where(eq(appKv.key, key)).get()?.value ?? null;
}

export function getKvNumber(db: Db, key: string): number | null {
  const v = getKv(db, key);
  if (v === null) return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

export function setKv(db: Db, key: string, value: string | number, now: number) {
  db.insert(appKv)
    .values({ key, value: String(value), updatedAt: now })
    .onConflictDoUpdate({ target: appKv.key, set: { value: String(value), updatedAt: now } })
    .run();
}

export function deleteKv(db: Db, key: string) {
  db.delete(appKv).where(eq(appKv.key, key)).run();
}
