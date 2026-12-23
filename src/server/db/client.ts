import fs from 'node:fs';
import path from 'node:path';
import Database from 'better-sqlite3';
import { type BetterSQLite3Database, drizzle } from 'drizzle-orm/better-sqlite3';
import * as schema from './schema.js';

export type Db = BetterSQLite3Database<typeof schema>;
export type Sqlite = Database.Database;

export interface DbHandle {
  db: Db;
  sqlite: Sqlite;
  close(): void;
}

/**
 * Opens (or creates) the SQLite database with the pragmas from ROADMAP §2.4.
 * Pass ':memory:' for an in-memory database.
 */
export function openDatabase(file: string): DbHandle {
  const isMemory = file === ':memory:';
  const isNew = isMemory || !fs.existsSync(file);
  if (!isMemory) fs.mkdirSync(path.dirname(file), { recursive: true });
  const sqlite = new Database(file);
  if (isNew) {
    // Must be set before the first table is created.
    sqlite.pragma('auto_vacuum = INCREMENTAL');
  }
  if (!isMemory) sqlite.pragma('journal_mode = WAL');
  sqlite.pragma('synchronous = NORMAL');
  sqlite.pragma('foreign_keys = ON');
  sqlite.pragma('busy_timeout = 5000');
  sqlite.pragma('temp_store = MEMORY');
  const db = drizzle(sqlite, { schema });
  return {
    db,
    sqlite,
    close() {
      if (sqlite.open) sqlite.close();
    },
  };
}
