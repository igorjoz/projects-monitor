// Favicon discovery (ROADMAP §11.3). Every request goes through safeFetch (SSRF-safe).
import { FetchFailure } from '../../lib/classify.js';
import { type Resolver, safeFetch } from '../../lib/safe-fetch.js';
import { detectImageType, ImageError, icoToLogo, type ProcessedImage, toLogoWebp } from './image.js';

export const FAVICON_MAX_BYTES = 512 * 1024;
export const FAVICON_TIMEOUT_MS = 8000;
/** At most this many icon URLs are tried per discovery. */
const MAX_CANDIDATES = 6;

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", '#39': "'" };
const decodeEntities = (s: string) =>
  s.replace(/&(amp|lt|gt|quot|apos|#39);/gi, (_, e: string) => ENTITIES[e.toLowerCase()] ?? _);

/** Attributes of one tag, names lowercased. Handles double, single and unquoted values. */
function parseAttributes(tag: string): Record<string, string> {
  const attrs: Record<string, string> = {};
  const re = /([^\s"'<>/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
  // Skip the tag name.
  const body = tag.replace(/^<\s*[a-z]+/i, '').replace(/\/?>$/, '');
  for (const m of body.matchAll(re)) {
    const name = m[1]!.toLowerCase();
    if (!(name in attrs)) attrs[name] = decodeEntities(m[2] ?? m[3] ?? m[4] ?? '');
  }
  return attrs;
}

/** The largest edge declared in `sizes` ("16x16 32x32", "any" → Infinity, missing → 0). */
function largestSize(sizes: string | undefined): number {
  if (!sizes) return 0;
  let best = 0;
  for (const token of sizes.toLowerCase().split(/\s+/)) {
    if (token === 'any') return Number.POSITIVE_INFINITY;
    const m = /^(\d+)x(\d+)$/.exec(token);
    if (m) best = Math.max(best, Number(m[1]), Number(m[2]));
  }
  return best;
}

/**
 * Icon URLs from the document's `<link rel>` tags, in priority order (§11.3):
 * apple-touch-icon, SVG icon, the icon with the largest `sizes`, any icon, then /favicon.ico.
 * Relative hrefs are resolved against the final URL. Only http(s) URLs are returned, deduplicated.
 */
export function faviconCandidates(html: string, baseUrl: string): string[] {
  const headEnd = html.search(/<\/head\s*>|<body[\s>]/i);
  const head = headEnd >= 0 ? html.slice(0, headEnd) : html.slice(0, 64 * 1024);
  const touch: { href: string; size: number }[] = [];
  const svg: string[] = [];
  const icons: { href: string; size: number; index: number }[] = [];
  let index = 0;
  for (const m of head.matchAll(/<link\b[^>]*>/gi)) {
    const a = parseAttributes(m[0]);
    const href = a.href?.trim();
    if (!href) continue;
    const rel = (a.rel ?? '').toLowerCase().split(/\s+/);
    if (rel.includes('apple-touch-icon') || rel.includes('apple-touch-icon-precomposed')) {
      touch.push({ href, size: largestSize(a.sizes) });
    } else if (rel.includes('icon')) {
      if (a.type?.toLowerCase() === 'image/svg+xml' || /\.svg(?:[?#]|$)/i.test(href)) svg.push(href);
      else icons.push({ href, size: largestSize(a.sizes), index: index++ });
    }
  }
  const ordered = [
    ...touch.sort((x, y) => y.size - x.size).map((t) => t.href),
    ...svg,
    // Largest declared size first; icons without `sizes` keep document order after them.
    ...icons.sort((x, y) => y.size - x.size || x.index - y.index).map((i) => i.href),
    '/favicon.ico',
  ];
  const out: string[] = [];
  for (const href of ordered) {
    let url: URL;
    try {
      url = new URL(href, baseUrl);
    } catch {
      continue;
    }
    if (url.protocol !== 'http:' && url.protocol !== 'https:') continue;
    url.hash = '';
    const s = url.toString();
    if (!out.includes(s)) out.push(s);
  }
  return out;
}

export interface FetchOptions {
  allowPrivate?: boolean;
  resolver?: Resolver;
}

export interface FaviconResult {
  image: ProcessedImage;
  sourceUrl: string;
}

/** Fetches the app page, then tries each icon candidate until one is a usable image. */
export async function discoverFavicon(
  appUrl: string,
  opts: FetchOptions = {},
): Promise<FaviconResult | null> {
  const fetchOpts = {
    timeoutMs: FAVICON_TIMEOUT_MS,
    maxBodyBytes: FAVICON_MAX_BYTES,
    allowPrivate: opts.allowPrivate,
    resolver: opts.resolver,
  };
  let candidates: string[];
  try {
    const page = await safeFetch(appUrl, { ...fetchOpts, accept: 'text/html,application/xhtml+xml' });
    const html = page.status < 400 && page.body ? page.body.toString('utf8') : '';
    candidates = faviconCandidates(html, page.finalUrl);
  } catch (err) {
    // A blocked target stays blocked for its icons too. Anything else may still serve /favicon.ico.
    if (err instanceof FetchFailure && (err.kind === 'blocked_target' || err.kind === 'invalid_url'))
      throw err;
    candidates = faviconCandidates('', appUrl);
  }
  for (const url of candidates.slice(0, MAX_CANDIDATES)) {
    try {
      const res = await safeFetch(url, { ...fetchOpts, accept: 'image/*' });
      if (res.status !== 200 || !res.body?.length) continue;
      const kind = detectImageType(res.body);
      if (!kind) continue;
      const image = kind === 'ico' ? await icoToLogo(res.body) : await toLogoWebp(res.body, kind);
      return { image, sourceUrl: url };
    } catch (err) {
      if (err instanceof ImageError || err instanceof FetchFailure) continue;
      throw err;
    }
  }
  return null;
}
