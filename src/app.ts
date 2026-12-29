import express, { Router, type Express } from 'express';
import cors from 'cors';
import helmet from 'helmet';
import type { Config } from './config.js';
import type { Db } from './db/index.js';
import { createAuthGuards } from './middleware/auth.js';
import { errorHandler, notFoundHandler } from './middleware/errors.js';
import { authRoutes, profileRoutes } from './modules/auth/routes.js';
import { AuthService } from './modules/auth/service.js';

export interface AppDeps {
  config: Config;
  db: Db;
}

export function createApp({ config, db }: AppDeps): Express {
  const app = express();
  app.use(helmet());
  app.use(cors());
  app.use(express.json({ limit: '100kb' }));

  app.get('/health', (_req, res) => {
    db.prepare('SELECT 1').get();
    res.json({ status: 'ok' });
  });

  const auth = new AuthService(db, config);
  const guards = createAuthGuards(auth);

  const v1 = Router();
  v1.use('/auth', authRoutes(auth));
  v1.use('/me', profileRoutes(auth, guards));
  app.use('/api/v1', v1);

  app.use(notFoundHandler);
  app.use(errorHandler);
  return app;
}
