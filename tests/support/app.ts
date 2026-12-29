import { randomUUID } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Express } from 'express';
import request from 'supertest';
import { createApp } from '../../src/app.js';
import { loadConfig, type Config } from '../../src/config.js';
import { createContainer, type Container } from '../../src/container.js';
import { openDatabase, type Db } from '../../src/db/index.js';
import { hashPassword } from '../../src/lib/password.js';
import { UserRepository, type Role } from '../../src/modules/auth/repository.js';

export const API = '/api/v1';
export const PASSWORD = 'test-password';

const uploadDir = mkdtempSync(join(tmpdir(), 'goodphone-test-'));
process.on('exit', () => rmSync(uploadDir, { recursive: true, force: true }));

export interface TestContext {
  app: Express;
  db: Db;
  config: Config;
  services: Container;
}

export function createTestApp(env: NodeJS.ProcessEnv = {}): TestContext {
  const config = loadConfig({
    NODE_ENV: 'test',
    DATABASE_PATH: ':memory:',
    UPLOAD_DIR: uploadDir,
    JWT_SECRET: 'test-secret-that-is-long-enough-for-hs256',
    ...env,
  });
  const db = openDatabase(config.databasePath);
  const services = createContainer({ config, db });
  return { app: createApp({ config, db, services }), db, config, services };
}

export interface TestSession {
  id: string;
  email: string;
  accessToken: string;
  refreshToken: string;
  /** The header to pass to supertest's `.set()`. */
  auth: { Authorization: string };
}

/** Creates an account in the database and signs in through the API. */
export async function signIn({ app, db }: TestContext, role: Role = 'customer') {
  const id = randomUUID();
  const email = `${id}@example.com`;
  const now = new Date().toISOString();
  new UserRepository(db).insert({
    id,
    email,
    // The cheapest cost keeps the suite fast; real hashes are covered by the register tests.
    password_hash: await hashPassword(PASSWORD, { N: 2, r: 1, p: 1 }),
    first_name: 'Test',
    last_name: role,
    phone: '0912345678',
    role,
    token_version: 0,
    created_at: now,
    updated_at: now,
  });
  const res = await request(app).post(`${API}/auth/login`).send({ email, password: PASSWORD });
  const { accessToken, refreshToken } = res.body as TestSession;
  const session: TestSession = {
    id,
    email,
    accessToken,
    refreshToken,
    auth: { Authorization: `Bearer ${accessToken}` },
  };
  return session;
}

export const sampleProduct = {
  name: 'Sample Phone',
  brand: 'Xiaomi',
  price: 5_000_000,
  stock: 20,
  specs: { screenSize: '6.7 inch', ram: '8 GB' },
};

/** Adds a product through the admin API and returns its id. */
export async function addProduct(
  { app }: TestContext,
  admin: TestSession,
  fields: Partial<typeof sampleProduct> = {},
): Promise<string> {
  const res = await request(app)
    .post(`${API}/admin/products`)
    .set(admin.auth)
    .send({ ...sampleProduct, ...fields });
  return (res.body as { id: string }).id;
}

export const delivery = {
  recipientName: 'Nguyễn An',
  phone: '0912345678',
  shippingAddress: { street: '12 Example Street', ward: 'Ward 1', district: 'District 1' },
};

/** Places an order; without a session it is a guest order. */
export function placeOrder({ app }: TestContext, body: object, session?: TestSession) {
  return request(app)
    .post(`${API}/orders`)
    .set(session?.auth ?? {})
    .send({ ...delivery, ...body });
}
