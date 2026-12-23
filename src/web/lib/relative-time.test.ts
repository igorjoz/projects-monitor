import { describe, expect, it } from 'vitest';
import { relativeTime, untilTime } from './relative-time';

const NOW = Date.UTC(2026, 0, 15, 12, 0, 0);

describe('relativeTime', () => {
  it('says "just now" for recent and future timestamps (clock skew)', () => {
    expect(relativeTime(NOW - 10_000, NOW)).toBe('just now');
    expect(relativeTime(NOW + 60_000, NOW)).toBe('just now');
  });
  it('uses the largest fitting unit', () => {
    expect(relativeTime(NOW - 5 * 60_000, NOW)).toBe('5 minutes ago');
    expect(relativeTime(NOW - 3 * 3_600_000, NOW)).toBe('3 hours ago');
    expect(relativeTime(NOW - 86_400_000, NOW)).toBe('yesterday');
    expect(relativeTime(NOW - 14 * 86_400_000, NOW)).toBe('2 weeks ago');
  });
});

describe('untilTime', () => {
  it('formats countdowns', () => {
    expect(untilTime(NOW + 26_000, NOW)).toBe('in 26 s');
    expect(untilTime(NOW - 5000, NOW)).toBe('now');
    expect(untilTime(NOW + 5 * 60_000, NOW)).toBe('in 5 min');
  });
});
