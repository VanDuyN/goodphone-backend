import express, { type Express } from 'express';
import cors from 'cors';
import helmet from 'helmet';
import type { Config } from './config.js';
import type { Db } from './db/index.js';
import { errorHandler, notFoundHandler } from './middleware/errors.js';

export interface AppDeps {
  config: Config;
  db: Db;
}

export function createApp({ db }: AppDeps): Express {
  const app = express();
  app.use(helmet());
  app.use(cors());
  app.use(express.json({ limit: '100kb' }));

  app.get('/health', (_req, res) => {
    db.prepare('SELECT 1').get();
    res.json({ status: 'ok' });
  });

  app.use(notFoundHandler);
  app.use(errorHandler);
  return app;
}
