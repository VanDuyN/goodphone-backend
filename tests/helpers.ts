import type { Express } from 'express';
import { createApp } from '../src/app.js';
import { loadConfig, type Config } from '../src/config.js';
import { openDatabase, type Db } from '../src/db/index.js';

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
