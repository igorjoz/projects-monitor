// Relative time computed in the browser from stored timestamps (ROADMAP §10.7, DESIGN §7.9).

const rtf = new Intl.RelativeTimeFormat('en', { numeric: 'auto' });

const UNITS: [Intl.RelativeTimeFormatUnit, number][] = [
  ['year', 365 * 86_400_000],
  ['month', 30 * 86_400_000],
  ['week', 7 * 86_400_000],
  ['day', 86_400_000],
  ['hour', 3_600_000],
  ['minute', 60_000],
  ['second', 1000],
];

export function relativeTime(t: number, now: number): string {
  const diff = t - now;
  const abs = Math.abs(diff);
  // Future timestamps (clock skew) and anything under 45 s → "just now".
  if (diff > 0 || abs < 45_000) return 'just now';
  for (const [unit, ms] of UNITS) {
    if (abs >= ms || unit === 'second') {
      const value = Math.round(diff / ms);
      return rtf.format(value, unit);
    }
  }
  return 'just now';
}

/** "in 26 s" style countdown for upcoming events. */
export function untilTime(t: number, now: number): string {
  const s = Math.max(0, Math.round((t - now) / 1000));
  if (s < 60) return s <= 1 ? 'now' : `in ${s} s`;
  const m = Math.round(s / 60);
  return `in ${m} min`;
}

const absolute = new Intl.DateTimeFormat('en', { dateStyle: 'medium', timeStyle: 'medium' });
const tableFmt = new Intl.DateTimeFormat('en', {
  month: 'short',
  day: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
});
const timeFmt = new Intl.DateTimeFormat('en', { hour: '2-digit', minute: '2-digit', hour12: false });
const dayFmt = new Intl.DateTimeFormat('en', { weekday: 'short' });
const dateFmt = new Intl.DateTimeFormat('en', { month: 'short', day: 'numeric' });

export const formatAbsolute = (t: number) => absolute.format(t);
export const formatTable = (t: number) => tableFmt.format(t);
export const formatClock = (t: number) => timeFmt.format(t);
export const formatWeekday = (t: number) => dayFmt.format(t);
export const formatDate = (t: number) => dateFmt.format(t);
