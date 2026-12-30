import express, { Router, type Express } from 'express';
import compression from 'compression';
import cors from 'cors';
import helmet from 'helmet';
import type { Logger } from 'pino';
import type { Config } from './config.js';
import type { Container } from './container.js';
import { pingDatabase, type Db } from './db/index.js';
import { createAuthGuards } from './middleware/auth.js';
import { errorHandler, notFoundHandler } from './middleware/errors.js';
import { ApiError } from './lib/errors.js';
import { docsRoutes } from './docs.js';
import { requestLog } from './middleware/request-log.js';
import { accountRoutes } from './modules/account/routes.js';
import { addressRoutes } from './modules/addresses/routes.js';
import { passwordResetRoutes } from './modules/password-reset/routes.js';
import { authRoutes } from './modules/auth/routes.js';
import { cartRoutes } from './modules/cart/routes.js';
import { adminChatRoutes, chatRoutes } from './modules/chat/routes.js';
import { adminCustomerRoutes } from './modules/customers/routes.js';
import { adminDiscountRoutes } from './modules/discounts/routes.js';
import { favouriteRoutes } from './modules/favourites/routes.js';
import { adminOrderRoutes, orderRoutes } from './modules/orders/routes.js';
import { adminProductRoutes, productRoutes } from './modules/products/routes.js';
import { adminReviewRoutes, reviewRoutes } from './modules/reviews/routes.js';
import { stockAlertRoutes } from './modules/stock-alerts/routes.js';
import { adminStatsRoutes } from './modules/stats/routes.js';

export interface AppDeps {
  config: Config;
  db: Db;
  services: Container;
  logger: Logger;
}

export function createApp({ config, db, services, logger }: AppDeps): Express {
  const app = express();
  app.set('trust proxy', config.trustProxy);
  app.use(requestLog(logger));
  app.use('/docs', docsRoutes());
  app.use(helmet());
  // The Android app needs no CORS. It is for web pages, and only for the ones named here.
  if (config.corsOrigins.length > 0) {
    app.use(cors({ origin: config.corsOrigins, exposedHeaders: ['Retry-After', 'X-Request-Id'] }));
  }
  // Lists shrink to a fraction on a phone connection. Photos are compressed already and pass as is.
  app.use(compression());
  app.use(express.json({ limit: '100kb' }));

  // A host restarts the server when `/health` fails, and only stops sending requests to it when
  // `/ready` does. A restart does not mend a database, so just the second one looks at it.
  app.get('/health', (_req, res) => {
    res.json({ status: 'ok' });
  });
  app.get('/ready', (_req, res) => {
    try {
      pingDatabase(db);
    } catch (error) {
      res.err = error as Error;
      throw new ApiError(503, 'NOT_READY', 'The database does not answer');
    }
    res.json({ status: 'ready' });
  });

  // File names are random and never reused, so clients may cache them for good.
  app.use(
    '/uploads',
    express.static(config.uploadDir, {
      index: false,
      immutable: true,
      maxAge: '365d',
      setHeaders: (res) => res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin'),
    }),
  );

  const guards = createAuthGuards(services.auth);
  const v1 = Router();
  // Without a word about it, a client may guess how long an answer stays true. The catalogue may be
  // kept but has to be checked by its ETag, because prices and stock move. The rest is personal.
  v1.use((_req, res, next) => {
    res.set('Cache-Control', 'no-store');
    next();
  });
  v1.use(['/products', '/brands'], (_req, res, next) => {
    res.set('Cache-Control', 'private, no-cache');
    next();
  });
  v1.use('/auth/password-reset', passwordResetRoutes(services.passwordResets));
  v1.use('/auth', authRoutes(services.auth));
  v1.use('/me/favourites', favouriteRoutes(services.favourites, guards));
  v1.use('/me/stock-alerts', stockAlertRoutes(services.stockAlerts, guards));
  v1.use('/me/chat', chatRoutes(services.chat, guards));
  v1.use('/me', accountRoutes(services.account, services.emailChange, services.auth, guards));
  v1.use(productRoutes(services.products));
  v1.use(reviewRoutes(services.reviews, guards));
  v1.use('/cart', cartRoutes(services.cart, guards));
  v1.use('/addresses', addressRoutes(services.addresses, guards));
  v1.use('/orders', orderRoutes(services.checkout, services.orders, services.returns, guards));
  v1.use('/admin/products', adminProductRoutes(services.products, guards));
  v1.use('/admin/orders', adminOrderRoutes(services.orders, services.returns, guards));
  v1.use('/admin/discounts', adminDiscountRoutes(services.discounts, guards));
  v1.use('/admin/customers', adminCustomerRoutes(services.customers, guards));
  v1.use('/admin/stats', adminStatsRoutes(services.stats, guards));
  v1.use('/admin/reviews', adminReviewRoutes(services.reviews, guards));
  v1.use('/admin/chats', adminChatRoutes(services.chat, guards));
  app.use('/api/v1', v1);

  app.use(notFoundHandler);
  app.use(errorHandler);
  return app;
}
