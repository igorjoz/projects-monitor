import { createRequire } from 'node:module';
import { sql } from 'drizzle-orm';
import type { Db } from '../../db/client.js';
import { technologies } from '../../db/schema.js';

/** Curated seed catalog: [slug, display name, simple-icons slug | null]. */
export const SEED_TECHNOLOGIES: [string, string, string | null][] = [
  ['laravel', 'Laravel', 'laravel'],
  ['php', 'PHP', 'php'],
  ['react', 'React', 'react'],
  ['typescript', 'TypeScript', 'typescript'],
  ['javascript', 'JavaScript', 'javascript'],
  ['python', 'Python', 'python'],
  ['django', 'Django', 'django'],
  ['fastapi', 'FastAPI', 'fastapi'],
  ['nodejs', 'Node.js', 'nodedotjs'],
  ['fastify', 'Fastify', 'fastify'],
  ['express', 'Express', 'express'],
  ['nextjs', 'Next.js', 'nextdotjs'],
  ['vite', 'Vite', 'vite'],
  ['tailwindcss', 'Tailwind CSS', 'tailwindcss'],
  ['postgresql', 'PostgreSQL', 'postgresql'],
  ['mysql', 'MySQL', 'mysql'],
  ['sqlite', 'SQLite', 'sqlite'],
  ['redis', 'Redis', 'redis'],
  ['docker', 'Docker', 'docker'],
  ['nginx', 'Nginx', 'nginx'],
  ['vuejs', 'Vue.js', 'vuedotjs'],
  ['svelte', 'Svelte', 'svelte'],
  ['go', 'Go', 'go'],
  ['rust', 'Rust', 'rust'],
  ['kotlin', 'Kotlin', 'kotlin'],
  ['swift', 'Swift', 'swift'],
  ['flutter', 'Flutter', 'flutter'],
  ['java', 'Java', 'openjdk'],
  ['csharp', 'C#', null],
  ['dotnet', '.NET', 'dotnet'],
  ['aws', 'AWS', null],
  ['linux', 'Linux', 'linux'],
  ['github-actions', 'GitHub Actions', 'githubactions'],
  ['openai', 'OpenAI', null],
  ['threejs', 'Three.js', 'threedotjs'],
];

interface Icon {
  slug: string;
  hex: string;
  path: string;
}

/** Idempotent seed (INSERT OR IGNORE). Runs synchronously at startup after migrations. */
export function seedTechnologies(db: Db, now: number) {
  const existing = db.select({ n: sql<number>`count(*)` }).from(technologies).get();
  if (existing && existing.n > 0) return;
  // Synchronous load is fine here: it happens once on first start.
  const require = createRequire(import.meta.url);
  const mod = require('simple-icons') as Record<string, Icon>;
  const bySlug = new Map(Object.values(mod).map((i) => [i.slug, i]));
  db.transaction((tx) => {
    for (const [slug, name, iconSlug] of SEED_TECHNOLOGIES) {
      const icon = iconSlug ? bySlug.get(iconSlug) : undefined;
      tx.insert(technologies)
        .values({
          slug,
          name,
          iconSvgPath: icon?.path ?? null,
          iconHex: icon?.hex ?? null,
          isCustom: false,
          createdAt: now,
        })
        .onConflictDoNothing()
        .run();
    }
  });
}
