import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import Database from 'better-sqlite3';
import { drizzle, type BetterSQLite3Database } from 'drizzle-orm/better-sqlite3';
import { toSearchText } from '../lib/search.js';
import { migrations } from './migrations.js';

/** The open file: for starting, migrating, transactions and closing. */
export type Db = Database.Database;

/** What repositories work with: typed queries on that same connection. */
export type Queries = BetterSQLite3Database;

export const createQueries = (db: Db): Queries => drizzle({ client: db });

/**
 * Runs work that must happen completely or not at all. It takes the write lock at the start, so what
 * the work reads cannot change before it writes. Inside another transaction it becomes part of it.
 */
export type Transact = <T>(work: () => T) => T;

export const createTransact =
  (db: Db): Transact =>
  (work) =>
    db.transaction(work).immediate();

/** Throws when the database cannot answer. */
export function pingDatabase(db: Db): void {
  db.prepare('SELECT 1').get();
}

export function openDatabase(path: string): Db {
  if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true });
  const db = new Database(path);
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');
  db.pragma('busy_timeout = 5000');
  db.function('search_text', { deterministic: true }, (text) => toSearchText(String(text)));
  migrate(db);
  return db;
}

export function migrate(db: Db): void {
  db.exec(`CREATE TABLE IF NOT EXISTS schema_migrations (
    id INTEGER PRIMARY KEY,
    name TEXT NOT NULL,
    applied_at TEXT NOT NULL
  )`);
  const isApplied = db.prepare('SELECT 1 FROM schema_migrations WHERE id = ?');
  const record = db.prepare(
    'INSERT INTO schema_migrations (id, name, applied_at) VALUES (?, ?, ?)',
  );

  for (const migration of migrations) {
    if (isApplied.get(migration.id)) continue;
    db.transaction(() => {
      // Another process, such as a backup beside the server, may have got here first.
      if (isApplied.get(migration.id)) return;
      db.exec(migration.sql);
      record.run(migration.id, migration.name, new Date().toISOString());
    }).immediate();
  }
}
