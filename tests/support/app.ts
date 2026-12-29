import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Express } from 'express';
import { createApp } from '../../src/app.js';
import { loadConfig, type Config } from '../../src/config.js';
import { createContainer, type Container } from '../../src/container.js';
import { openDatabase, type Db } from '../../src/db/index.js';

export const API = '/api/v1';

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
