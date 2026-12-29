import { readFileSync } from 'node:fs';
import { is } from 'drizzle-orm';
import { getTableConfig, SQLiteTable } from 'drizzle-orm/sqlite-core';
import { expect, it } from 'vitest';
import { openDatabase } from '../../src/db/index.js';
import * as schema from '../../src/db/schema.js';

interface ColumnInfo {
  name: string;
  type: string;
  notnull: 0 | 1;
  dflt_value: string | null;
  pk: number;
}

const tables = Object.values(schema)
  .filter((value) => is(value, SQLiteTable))
  .map((table) => getTableConfig(table));

it('describes every table that the migrations create', () => {
  const db = openDatabase(':memory:');
  const created = db
    .prepare<[], { name: string }>(
      `SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'
       AND name <> 'schema_migrations' ORDER BY name`,
    )
    .all();
  db.close();
  expect(tables.map((table) => table.name).sort()).toEqual(created.map((row) => row.name));
});

it.each(tables)('describes the columns of $name as they are', ({ name, columns, primaryKeys }) => {
  const db = openDatabase(':memory:');
  const actual = db.prepare<[], ColumnInfo>(`PRAGMA table_xinfo(${name})`).all();
  db.close();
  const keys = primaryKeys.flatMap((key) => key.columns.map((column) => column.name));

  expect(
    columns.map((column) => ({
      name: column.name,
      type: column.getSQLType().toUpperCase(),
      required: column.notNull,
      default:
        column.default === undefined ? null : String(column.mapToDriverValue(column.default)),
      key: column.primary || keys.includes(column.name),
    })),
  ).toEqual(
    actual.map((column) => ({
      name: column.name,
      type: column.type,
      required: column.notnull === 1 || column.pk > 0,
      default: column.dflt_value,
      key: column.pk > 0,
    })),
  );
});

it('lists every table and column in docs/DATA-MODEL.md', () => {
  const document = readFileSync(new URL('../../docs/DATA-MODEL.md', import.meta.url), 'utf8');
  const described = [...document.matchAll(/^### `(\w+)`$([^#]+)/gm)].map(([, name, text = '']) => {
    const columns = /^Columns: (.+)\.$/m.exec(text)?.[1] ?? '';
    return [name, [...columns.matchAll(/`(\w+)`/g)].map(([, column]) => column).sort()];
  });

  const db = openDatabase(':memory:');
  const actual = db
    .prepare<[], { name: string; columns: string }>(
      `SELECT t.name, group_concat(c.name) AS columns
       FROM sqlite_master t, pragma_table_xinfo(t.name) c
       WHERE t.type = 'table' AND t.name NOT LIKE 'sqlite_%' GROUP BY t.name`,
    )
    .all();
  db.close();
  expect(Object.fromEntries(described)).toEqual(
    Object.fromEntries(actual.map(({ name, columns }) => [name, columns.split(',').sort()])),
  );
});
