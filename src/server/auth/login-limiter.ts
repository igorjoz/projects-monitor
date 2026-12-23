// In-memory login throttling (ROADMAP §6.4). Single process, so memory is enough.

export const PER_IP_MAX = 5;
export const PER_IP_WINDOW_MS = 15 * 60_000;
export const GLOBAL_MAX = 20;
export const GLOBAL_WINDOW_MS = 60 * 60_000;
export const GLOBAL_LOCK_MS = 15 * 60_000;

export class LoginLimiter {
  private readonly perIp = new Map<string, number[]>();
  private global: number[] = [];
  private globalLockedUntil = 0;

  /** Returns ms to wait if blocked, or 0 when an attempt is allowed. */
  retryAfter(ip: string, now: number): number {
    if (now < this.globalLockedUntil) return this.globalLockedUntil - now;
    const hits = this.prune(this.perIp.get(ip) ?? [], now, PER_IP_WINDOW_MS);
    this.perIp.set(ip, hits);
    if (hits.length >= PER_IP_MAX) return hits[0]! + PER_IP_WINDOW_MS - now;
    return 0;
  }

  /** Records a failure. Returns true if this failure triggered the global lock. */
  recordFailure(ip: string, now: number): boolean {
    const hits = this.prune(this.perIp.get(ip) ?? [], now, PER_IP_WINDOW_MS);
    hits.push(now);
    this.perIp.set(ip, hits);
    this.global = this.prune(this.global, now, GLOBAL_WINDOW_MS);
    this.global.push(now);
    if (this.global.length >= GLOBAL_MAX && now >= this.globalLockedUntil) {
      this.globalLockedUntil = now + GLOBAL_LOCK_MS;
      this.global = [];
      return true;
    }
    return false;
  }

  recordSuccess(ip: string) {
    this.perIp.delete(ip);
  }

  private prune(hits: number[], now: number, window: number) {
    return hits.filter((t) => now - t < window);
  }
}
