import { describe, expect, it } from 'vitest';
import { formatDuration, formatMs, formatUptime } from './format.js';
import { normalizeAppUrl, parseGithubRepo, slugify } from './url.js';

describe('format', () => {
  it('formatUptime never rounds up to 100%', () => {
    expect(formatUptime(0.99999)).toBe('99.99%');
    expect(formatUptime(1)).toBe('100%');
    expect(formatUptime(null)).toBe('No data');
  });
  it('formatDuration shows the two largest units', () => {
    expect(formatDuration(45_000)).toBe('45s');
    expect(formatDuration(200_000)).toBe('3m 20s');
    expect(formatDuration(3 * 3_600_000 + 5 * 60_000)).toBe('3h 5m');
    expect(formatDuration(52 * 3_600_000)).toBe('2d 4h');
  });
  it('formatMs', () => {
    expect(formatMs(412.4)).toBe('412 ms');
    expect(formatMs(1240)).toBe('1.24 s');
    expect(formatMs(null)).toBe('—');
  });
});

describe('url helpers', () => {
  it('normalizes app URLs and rejects credentials / non-http', () => {
    expect(normalizeAppUrl('https://Example.com')).toBe('https://example.com/');
    expect(normalizeAppUrl('ftp://example.com')).toBeNull();
    expect(normalizeAppUrl('https://user:pw@example.com')).toBeNull();
  });
  it('parses GitHub repos', () => {
    expect(parseGithubRepo('igorjoz/app')).toEqual({ owner: 'igorjoz', repo: 'app' });
    expect(parseGithubRepo('https://github.com/igorjoz/app.git')).toEqual({ owner: 'igorjoz', repo: 'app' });
    expect(parseGithubRepo('not a repo')).toBeNull();
  });
  it('slugifies', () => {
    expect(slugify('Mój Projekt!')).toBe('moj-projekt');
  });
});
