import { randomUUID } from 'node:crypto';
import type { Express } from 'express';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { loadConfig, type Config } from '../src/config.js';
import { openDatabase, type Db } from '../src/db/index.js';
import { hashPassword } from '../src/lib/password.js';
import { UserRepository, type Role } from '../src/modules/auth/repository.js';

export const API = '/api/v1';
export const PASSWORD = 'test-password';

export interface TestContext {
  app: Express;
  db: Db;
  config: Config;
}

export function createTestApp(env: NodeJS.ProcessEnv = {}): TestContext {
  const config = loadConfig({
    NODE_ENV: 'test',
    DATABASE_PATH: ':memory:',
    JWT_SECRET: 'test-secret-that-is-long-enough-for-hs256',
    ...env,
  });
  const db = openDatabase(config.databasePath);
  return { app: createApp({ config, db }), db, config };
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
