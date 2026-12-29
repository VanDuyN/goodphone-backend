import Database from 'better-sqlite3';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it, vi } from 'vitest';
import { migrate, openDatabase } from '../../src/db/index.js';
import { migrations } from '../../src/db/migrations.js';
import { toSearchText } from '../../src/lib/search.js';

/** A database as an older version of the server left it. */
function databaseAt(lastId: number) {
  const db = new Database(':memory:');
  db.pragma('foreign_keys = ON');
  db.function('search_text', { deterministic: true }, (text) => toSearchText(String(text)));
  db.exec('CREATE TABLE schema_migrations (id INTEGER PRIMARY KEY, name TEXT, applied_at TEXT)');
  for (const { id, name, sql } of migrations.filter((migration) => migration.id <= lastId)) {
    db.exec(sql);
    db.prepare(`INSERT INTO schema_migrations VALUES (?, ?, '')`).run(id, name);
  }
  return db;
}

it('keeps the totals of orders from before there were discount codes', () => {
  const db = databaseAt(14);
  db.exec(`
    INSERT INTO orders (id, code, status, recipient_name, recipient_search, phone, street, ward,
      district, city, note, subtotal, shipping_fee, total, payment_method, payment_status, created_at)
    VALUES ('o', 'GP-1', 'pending', '', '', '', '', '', '', '', '', 500, 30, 530, 'cod', 'unpaid', '');
    INSERT INTO products (id, name, name_search, brand, price, stock, specs, created_at, updated_at)
    VALUES ('p', 'Phone', 'phone', 'Demo', 500, 1, '{}', '', '');
    INSERT INTO order_items (order_id, product_id, position, name, unit_price, quantity)
    VALUES ('o', 'p', 0, 'Phone', 500, 1);
  `);
  migrate(db);
  const total = db.prepare('SELECT total, discount FROM orders');
  expect(total.get()).toEqual({ total: 530, discount: 0 });
  expect(db.prepare('SELECT COUNT(*) FROM order_items').pluck().get()).toBe(1);
  expect(db.pragma('foreign_key_check')).toEqual([]);

  db.exec('UPDATE orders SET discount = 100');
  expect(total.get()).toEqual({ total: 430, discount: 100 });
  expect(() => db.exec('UPDATE orders SET discount = 501')).toThrow(/CHECK/);
});

it('keeps a password code that was already mailed, and where it went', () => {
  const db = databaseAt(17);
  db.exec(`
    INSERT INTO users (id, email, password_hash, first_name, last_name, phone, role, created_at, updated_at)
    VALUES ('u', 'u@example.com', '', '', '', '', 'customer', '', '');
    INSERT INTO password_resets VALUES ('u', 'hash', 2, 'then', 'later');
  `);
  migrate(db);
  expect(db.prepare('SELECT * FROM one_time_codes').all()).toEqual([
    {
      user_id: 'u',
      purpose: 'password-reset',
      sent_to: 'u@example.com',
      code_hash: 'hash',
      attempts: 2,
      created_at: 'then',
      expires_at: 'later',
    },
  ]);
});

it('keeps the mails that were waiting, and still drops them with their account', () => {
  const db = databaseAt(25);
  db.exec(`
    INSERT INTO users (id, email, password_hash, first_name, last_name, phone, role, created_at, updated_at)
    VALUES ('u', 'u@example.com', '', '', '', '', 'customer', '', '');
    INSERT INTO mails VALUES ('m', 'u', 'u@example.com', 'Subject', 'Body', 3, 'later', 'then');
  `);
  migrate(db);
  expect(db.prepare('SELECT * FROM mails').all()).toEqual([
    {
      id: 'm',
      user_id: 'u',
      recipient: 'u@example.com',
      subject: 'Subject',
      body: 'Body',
      tries: 3,
      try_at: 'later',
      created_at: 'then',
    },
  ]);
  db.exec('DELETE FROM users');
  expect(db.prepare('SELECT COUNT(*) FROM mails').pluck().get()).toBe(0);
});

it('leaves alone what another process did while it waited for the lock', () => {
  const folder = mkdtempSync(join(tmpdir(), 'goodphone-'));
  const file = join(folder, 'shop.db');
  const db = new Database(file);
  try {
    const transaction = db.transaction.bind(db);
    // The other one gets in between looking at the list of migrations and taking the lock.
    vi.spyOn(db, 'transaction').mockImplementationOnce((work) => {
      openDatabase(file).close();
      return transaction(work);
    });
    migrate(db);
    const applied = db.prepare('SELECT id FROM schema_migrations ORDER BY id').pluck().all();
    expect(applied).toEqual(migrations.map(({ id }) => id));
  } finally {
    db.close();
    rmSync(folder, { recursive: true, force: true });
  }
});
