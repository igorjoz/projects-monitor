import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { migrate } from 'drizzle-orm/better-sqlite3/migrator';
import { seedTechnologies } from '../modules/technologies/catalog.js';
import type { Db } from './client.js';

// src/server/db → repo root, and dist/server/db → app root: both three levels up.
const MIGRATIONS_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../drizzle');

export function runMigrations(db: Db, now: number) {
  migrate(db, { migrationsFolder: MIGRATIONS_DIR });
  seedTechnologies(db, now);
}
