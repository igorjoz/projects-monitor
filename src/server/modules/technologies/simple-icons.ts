// Server-only access to the Simple Icons catalog (ROADMAP §11.5).
// The package is large, so it is loaded lazily and never shipped to the browser.
import type { SimpleIconHit } from '../../../shared/types.js';

interface SimpleIcon {
  title: string;
  slug: string;
  hex: string;
  path: string;
}

let bySlug: Map<string, SimpleIcon> | null = null;
let all: SimpleIcon[] = [];

async function load() {
  if (!bySlug) {
    const mod = (await import('simple-icons')) as unknown as Record<string, SimpleIcon>;
    all = Object.values(mod).filter((i) => i && typeof i === 'object' && 'slug' in i);
    bySlug = new Map(all.map((i) => [i.slug, i]));
  }
  return bySlug;
}

export async function getSimpleIcon(slug: string): Promise<SimpleIconHit | null> {
  const icon = (await load()).get(slug);
  return icon ? { slug: icon.slug, title: icon.title, hex: icon.hex, path: icon.path } : null;
}

export async function searchSimpleIcons(q: string, limit = 20): Promise<SimpleIconHit[]> {
  await load();
  const needle = q.trim().toLowerCase();
  if (!needle) return [];
  const scored: { icon: SimpleIcon; score: number }[] = [];
  for (const icon of all) {
    const title = icon.title.toLowerCase();
    let score = -1;
    if (title === needle || icon.slug === needle) score = 0;
    else if (title.startsWith(needle) || icon.slug.startsWith(needle)) score = 1;
    else if (title.includes(needle) || icon.slug.includes(needle)) score = 2;
    if (score >= 0) scored.push({ icon, score });
  }
  scored.sort((a, b) => a.score - b.score || a.icon.title.length - b.icon.title.length);
  return scored
    .slice(0, limit)
    .map(({ icon }) => ({ slug: icon.slug, title: icon.title, hex: icon.hex, path: icon.path }));
}
