import crypto from 'node:crypto';
import { and, eq, lt, ne, or } from 'drizzle-orm';
import type { Db } from '../db/client.js';
import { adminUsers, sessions } from '../db/schema.js';

export const TOUCH_INTERVAL_MS = 5 * 60_000;

export const sha256 = (s: string) => crypto.createHash('sha256').update(s).digest('hex');
export const randomToken = (bytes = 32) => crypto.randomBytes(bytes).toString('base64url');

export interface SessionConfig {
  idleMs: number;
  absoluteMs: number;
}

export interface ValidSession {
  idHash: string;
  userId: number;
  username: string;
  csrfToken: string;
  absoluteExpiresAt: number;
}

export class SessionStore {
  constructor(
    private readonly db: Db,
    private readonly cfg: SessionConfig,
  ) {}

  /** Creates a session and returns the raw token (only ever sent in the cookie). */
  create(userId: number, now: number, meta: { ip?: string; userAgent?: string } = {}) {
    const token = randomToken();
    const csrfToken = randomToken();
    const row = {
      idHash: sha256(token),
      userId,
      csrfToken,
      createdAt: now,
      lastSeenAt: now,
      idleExpiresAt: now + this.cfg.idleMs,
      absoluteExpiresAt: now + this.cfg.absoluteMs,
      ip: meta.ip ?? null,
      userAgent: meta.userAgent?.slice(0, 200) ?? null,
    };
    this.db.insert(sessions).values(row).run();
    return { token, csrfToken, absoluteExpiresAt: row.absoluteExpiresAt };
  }

  /** Validates a raw token. Deletes and rejects expired sessions; touches last_seen at most every 5 min. */
  validate(token: string, now: number): ValidSession | null {
    if (!token || token.length > 200) return null;
    const idHash = sha256(token);
    const row = this.db
      .select({
        idHash: sessions.idHash,
        userId: sessions.userId,
        csrfToken: sessions.csrfToken,
        lastSeenAt: sessions.lastSeenAt,
        idleExpiresAt: sessions.idleExpiresAt,
        absoluteExpiresAt: sessions.absoluteExpiresAt,
        username: adminUsers.username,
      })
      .from(sessions)
      .innerJoin(adminUsers, eq(adminUsers.id, sessions.userId))
      .where(eq(sessions.idHash, idHash))
      .get();
    if (!row) return null;
    if (now >= row.idleExpiresAt || now >= row.absoluteExpiresAt) {
      this.revoke(idHash);
      return null;
    }
    if (now - row.lastSeenAt >= TOUCH_INTERVAL_MS) {
      this.db
        .update(sessions)
        .set({ lastSeenAt: now, idleExpiresAt: Math.min(now + this.cfg.idleMs, row.absoluteExpiresAt) })
        .where(eq(sessions.idHash, idHash))
        .run();
    }
    return {
      idHash,
      userId: row.userId,
      username: row.username,
      csrfToken: row.csrfToken,
      absoluteExpiresAt: row.absoluteExpiresAt,
    };
  }

  revoke(idHash: string) {
    this.db.delete(sessions).where(eq(sessions.idHash, idHash)).run();
  }

  /** Revokes all sessions of a user, optionally keeping one. Returns the number removed. */
  revokeAllForUser(userId: number, exceptIdHash?: string) {
    const where = exceptIdHash
      ? and(eq(sessions.userId, userId), ne(sessions.idHash, exceptIdHash))
      : eq(sessions.userId, userId);
    return this.db.delete(sessions).where(where).run().changes;
  }

  revokeAll() {
    return this.db.delete(sessions).run().changes;
  }

  purgeExpired(now: number) {
    return this.db
      .delete(sessions)
      .where(or(lt(sessions.idleExpiresAt, now), lt(sessions.absoluteExpiresAt, now)))
      .run().changes;
  }
}
