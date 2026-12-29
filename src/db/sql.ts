import { count, sql, type SQL, type SQLWrapper } from 'drizzle-orm';
import type { SQLiteTable } from 'drizzle-orm/sqlite-core';
import { containsPattern } from '../lib/search.js';
import type { Queries } from './index.js';

/** Matches rows where the value contains the text as typed: `%` and `_` stand for themselves. */
export function contains(value: SQLWrapper, text: string): SQL {
  return sql`${value} LIKE ${containsPattern(text)} ESCAPE '\\'`;
}

export function countRows(db: Queries, table: SQLiteTable, filter: SQL | undefined): number {
  return db.select({ total: count() }).from(table).where(filter).get()?.total ?? 0;
}

/**
 * A value that a query works out per row from another table. Drizzle leaves the table names out of
 * the fields of a query on one table, which would turn `users.id` in here into the id of the inner
 * table. It does not look inside a nested expression, so this nests it.
 */
export function perRow<T>(query: SQL): SQL<T> {
  return sql<T>`(${query})`;
}
