import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Express } from 'express';
import { createApp } from '../../src/app.js';
import { loadConfig, type Config } from '../../src/config.js';
import { createContainer, type Container } from '../../src/container.js';
import { openDatabase, type Db } from '../../src/db/index.js';
import { createLogger } from '../../src/lib/logger.js';
import type { Mail } from '../../src/lib/mailer.js';
import type { Logger } from 'pino';
import { checkAnswers } from './answers.js';

export const API = '/api/v1';

const uploadDir = mkdtempSync(join(tmpdir(), 'goodphone-test-'));
process.on('exit', () => rmSync(uploadDir, { recursive: true, force: true }));

export interface TestContext {
  app: Express;
  db: Db;
  config: Config;
  services: Container;
  logger: Logger;
  /** What the app sent, oldest first. */
  mails: Mail[];
}

export function createTestApp(env: NodeJS.ProcessEnv = {}): TestContext {
  const config = loadConfig({
    NODE_ENV: 'test',
    LOG_LEVEL: 'silent',
    DATABASE_PATH: ':memory:',
    UPLOAD_DIR: uploadDir,
    JWT_SECRET: 'test-secret-that-is-long-enough-for-hs256',
    ...env,
  });
  const db = openDatabase(config.databasePath);
  const logger = createLogger(config.logLevel);
  const mails: Mail[] = [];
  const sendMail = (mail: Mail) => {
    mails.push(mail);
    return Promise.resolve();
  };
  const services = createContainer({ config, db, logger, sendMail });
  return {
    app: checkAnswers(createApp({ config, db, services, logger })),
    db,
    config,
    services,
    logger,
    mails,
  };
}
