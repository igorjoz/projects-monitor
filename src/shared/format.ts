// Formatting helpers shared by server (emails) and web (ROADMAP §14.4, DESIGN §14.2).

/** Largest two units: 45s, 12m 40s, 3h 5m, 2d 4h. */
export function formatDuration(ms: number): string {
  const s = Math.max(0, Math.round(ms / 1000));
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  if (m < 60) {
    const rs = s % 60;
    return rs ? `${m}m ${rs}s` : `${m}m`;
  }
  const h = Math.floor(m / 60);
  if (h < 24) {
    const rm = m % 60;
    return rm ? `${h}h ${rm}m` : `${h}h`;
  }
  const d = Math.floor(h / 24);
  const rh = h % 24;
  return rh ? `${d}d ${rh}h` : `${d}d`;
}

/** 412 ms, 1.24 s. */
export function formatMs(ms: number | null | undefined): string {
  if (ms === null || ms === undefined) return '—';
  if (ms < 1000) return `${Math.round(ms)} ms`;
  return `${(ms / 1000).toFixed(2)} s`;
}

/** Uptime ratio (0..1) → 99.95%, 100%, No data. */
export function formatUptime(ratio: number | null | undefined): string {
  if (ratio === null || ratio === undefined) return 'No data';
  if (ratio >= 1) return '100%';
  const pct = Math.floor(ratio * 10_000) / 100; // never round up to 100%
  return `${pct.toFixed(2)}%`;
}

export function formatCoverage(ratio: number): string {
  return `${Math.round(ratio * 100)}%`;
}
