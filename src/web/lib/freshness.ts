/** Monitor freshness (DESIGN §10.3): the last tick is stale after 90 s and alarming after 5 min. */
export const TICK_WARN_MS = 90_000;
export const TICK_DANGER_MS = 5 * 60_000;

export type Freshness = 'ok' | 'warning' | 'danger';

/** `null` age means the monitor has never ticked. */
export function freshnessOf(ageMs: number | null): Freshness {
  if (ageMs === null || ageMs > TICK_DANGER_MS) return 'danger';
  return ageMs > TICK_WARN_MS ? 'warning' : 'ok';
}
