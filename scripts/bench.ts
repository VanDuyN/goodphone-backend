import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { loadConfig } from '../src/config.js';
import { createContainer } from '../src/container.js';
import { openDatabase, type Db } from '../src/db/index.js';
import { createLogger } from '../src/lib/logger.js';

/*
 * Times the read routes on a shop that has been open for years, in a database in memory.
 * SQLite runs inside the server, so one slow query keeps every other customer waiting.
 */

const PRODUCTS = 5_000;
const CUSTOMERS = 5_000;
const ORDERS = 100_000;
const REVIEWED_PRODUCTS = 4;
const RUNS = 9;

const at = (index: number, from: string[]) => from[index % from.length] ?? '';

function fill(db: Db) {
  const start = Date.now();
  const minutesAgo = (minutes: number) => new Date(start - minutes * 60_000).toISOString();
  const statuses = ['pending', 'confirmed', 'shipping', 'delivered'];
  const productIds = Array.from({ length: PRODUCTS }, () => randomUUID());
  const customerIds = Array.from({ length: CUSTOMERS }, () => randomUUID());

  const addProduct = db.prepare(
    `INSERT INTO products (id, name, name_search, brand, price, stock, sold, specs, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, 50, ?, '{}', ?, ?)`,
  );
  const addCustomer = db.prepare(
    `INSERT INTO users (id, email, password_hash, first_name, last_name, phone, role, created_at, updated_at)
     VALUES (?, ?, '', 'An', 'Nguyễn', '0912345678', 'customer', ?, ?)`,
  );
  const addOrder = db.prepare(
    `INSERT INTO orders (id, code, user_id, status, recipient_name, recipient_search, phone, street,
       ward, district, city, note, subtotal, shipping_fee, payment_method, payment_status,
       created_at, completed_at)
     VALUES (?, ?, ?, ?, 'An', 'an', '0912345678', '', '', '', '', '', 2000, 0, 'cod',
       'unpaid', ?, ?)`,
  );
  const addItem = db.prepare(
    `INSERT INTO order_items (order_id, product_id, position, name, unit_price, quantity)
     VALUES (?, ?, ?, 'Phone', 1000, 1)`,
  );
  const addReview = db.prepare(
    `INSERT INTO reviews (id, product_id, user_id, rating, comment, created_at, updated_at)
     VALUES (?, ?, ?, 5, '', ?, ?)`,
  );

  db.transaction(() => {
    productIds.forEach((id, i) => {
      const time = minutesAgo(i);
      const brand = `Brand ${i % 8}`;
      addProduct.run(id, `Máy ${i}`, `may ${i}`, brand, 1_000_000 + i * 1000, i % 700, time, time);
    });
    customerIds.forEach((id, i) => {
      addCustomer.run(id, `customer${i}@example.com`, minutesAgo(i), minutesAgo(i));
    });
    for (let i = 0; i < ORDERS; i++) {
      const id = randomUUID();
      const time = minutesAgo(i * 5);
      const status = i % 4 === 0 ? at(i / 4, statuses) : 'completed';
      const completed = status === 'completed' ? time : null;
      addOrder.run(id, `GP${i}`, at(i, customerIds), status, time, completed);
      addItem.run(id, at(i, productIds), 0);
      addItem.run(id, at(i + 7, productIds), 1);
    }
    for (const productId of productIds.slice(0, REVIEWED_PRODUCTS)) {
      customerIds.forEach((userId, i) => {
        addReview.run(randomUUID(), productId, userId, minutesAgo(i), minutesAgo(i));
      });
    }
  })();
  return { productId: productIds[0] ?? '', customerId: customerIds[0] ?? '' };
}

const config = loadConfig({
  NODE_ENV: 'test',
  LOG_LEVEL: 'silent',
  DATABASE_PATH: ':memory:',
  JWT_SECRET: randomUUID(),
});
const logger = createLogger(config.logLevel);
const db = openDatabase(config.databasePath);
const services = createContainer({ config, db, logger, sendMail: undefined });
const app = createApp({ config, db, services, logger });

const { productId, customerId } = fill(db);
const account = { password: randomUUID(), firstName: 'A', lastName: 'B', phone: '0912345678' };
const { user, accessToken } = await services.auth.register({ ...account, email: 'a@example.com' });
const signedIn = { Authorization: `Bearer ${accessToken}` };

/** One account that is an admin and also has many orders, to call every route with. */
db.prepare('UPDATE orders SET user_id = ? WHERE user_id = ?').run(user.id, customerId);
db.prepare(`UPDATE users SET role = 'admin' WHERE id = ?`).run(user.id);

const paths = [
  '/products',
  '/products?q=may%2049&sort=price_asc',
  '/products?sort=best_selling&page=50',
  '/products?sort=top_rated',
  '/products/home',
  `/products/${productId}`,
  `/products/${productId}/related`,
  `/products/${productId}/reviews`,
  '/orders',
  '/admin/orders',
  '/admin/orders?q=an&page=500',
  '/admin/orders?status=pending',
  '/admin/customers',
  '/admin/customers?q=customer49',
  '/admin/customers?sort=top_spending',
  '/admin/stats',
  '/admin/stats/sales?from=2026-01-01&to=2026-12-31',
];

console.log(`${PRODUCTS} products, ${CUSTOMERS} customers, ${ORDERS} orders; fastest of ${RUNS}\n`);
for (const path of paths) {
  const times: number[] = [];
  for (let run = 0; run < RUNS; run++) {
    const start = performance.now();
    await request(app).get(`/api/v1${path}`).set(signedIn).expect(200);
    times.push(performance.now() - start);
  }
  // The fastest run says most about the query; the others also measure what else the computer does.
  const fastest = Math.min(...times);
  console.log(`${fastest.toFixed(1).padStart(8)} ms  ${path.replace(productId, ':id')}`);
}
db.close();
