/** URL helpers shared by server and web (WHATWG URL only). */

export const APP_URL_MAX = 2048;

/**
 * Normalises an app URL: absolute http(s), no credentials, no fragment.
 * Returns null when invalid.
 */
export function normalizeAppUrl(input: string): string | null {
  const raw = input.trim();
  if (!raw || raw.length > APP_URL_MAX) return null;
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return null;
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
  if (url.username || url.password) return null;
  if (!url.hostname) return null;
  url.hash = '';
  return url.toString();
}

const GITHUB_NAME = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/;
const GITHUB_REPO = /^[A-Za-z0-9._-]{1,100}$/;

/** Parses `owner/repo`, `https://github.com/owner/repo(.git)` or `git@github.com:owner/repo.git`. */
export function parseGithubRepo(input: string): { owner: string; repo: string } | null {
  let s = input.trim();
  if (!s) return null;
  s = s.replace(/^git@github\.com:/i, '');
  s = s.replace(/^https?:\/\/(www\.)?github\.com\//i, '');
  s = s.replace(/\.git$/i, '').replace(/\/+$/, '');
  const parts = s.split('/');
  if (parts.length < 2) return null;
  const [owner, repo] = parts as [string, string];
  if (!GITHUB_NAME.test(owner) || !GITHUB_REPO.test(repo) || repo === '.' || repo === '..') return null;
  return { owner, repo };
}

/** Lowercase URL-safe slug. */
export function slugify(input: string): string {
  return input
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/ł/g, 'l')
    .replace(/Ł/g, 'L')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60)
    .replace(/-+$/g, '');
}

export const SLUG_PATTERN = /^[a-z0-9](?:[a-z0-9-]{0,58}[a-z0-9])?$/;

export function hostnameOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return url;
  }
}
