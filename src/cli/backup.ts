import { cp, mkdir, rename } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import Database from 'better-sqlite3';
import type { Db } from '../db/index.js';

/**
 * Copies the database and the photos to a new folder and returns its path. It works while the
 * server runs: SQLite makes the copy, because copying a live file by hand can give a broken one.
 */
export async function backup(db: Db, uploadDir: string, directory: string): Promise<string> {
  const name = `goodphone-${new Date().toISOString().replace(/[:.]/g, '-')}`;
  const target = resolve(directory, name);
  // It gets its real name at the end, so a folder with that name is always complete.
  const unfinished = `${target}.unfinished`;
  await mkdir(unfinished, { recursive: true });

  const file = join(unfinished, 'goodphone.db');
  await db.backup(file);
  check(file);
  // After the database, so that every photo it names had been written by now.
  await cp(uploadDir, join(unfinished, 'uploads'), { recursive: true });

  await rename(unfinished, target);
  return target;
}

function check(file: string) {
  const copy = new Database(file);
  try {
    const result = copy.pragma('integrity_check', { simple: true });
    if (result !== 'ok') throw new Error(`The copy of the database is damaged: ${String(result)}`);
    // One file that can be moved on its own, without a write-ahead log beside it.
    copy.pragma('journal_mode = DELETE');
  } finally {
    copy.close();
  }
}
