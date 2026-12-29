import express, { Router, type Express } from 'express';
import cors from 'cors';
import helmet from 'helmet';
import type { Config } from './config.js';
import type { Db } from './db/index.js';
import { ImageStore } from './lib/images.js';
import { createAuthGuards } from './middleware/auth.js';
import { errorHandler, notFoundHandler } from './middleware/errors.js';
import { requestLog, type WriteLine } from './middleware/request-log.js';
import { addressRoutes } from './modules/addresses/routes.js';
import { AddressService } from './modules/addresses/service.js';
import { authRoutes, profileRoutes } from './modules/auth/routes.js';
import { AuthService } from './modules/auth/service.js';
import { cartRoutes } from './modules/cart/routes.js';
import { CartService } from './modules/cart/service.js';
import { adminCustomerRoutes } from './modules/customers/routes.js';
import { CustomerService } from './modules/customers/service.js';
import { favouriteRoutes } from './modules/favourites/routes.js';
import { FavouriteService } from './modules/favourites/service.js';
import { adminOrderRoutes, orderRoutes } from './modules/orders/routes.js';
import { OrderService } from './modules/orders/service.js';
import { adminProductRoutes, productRoutes } from './modules/products/routes.js';
import { ProductService } from './modules/products/service.js';
import { adminReviewRoutes, reviewRoutes } from './modules/reviews/routes.js';
import { ReviewService } from './modules/reviews/service.js';
import { adminStatsRoutes } from './modules/stats/routes.js';
import { StatsService } from './modules/stats/service.js';

export interface AppDeps {
  config: Config;
  db: Db;
  /** Receives one line per request. Silent when left out. */
  log?: WriteLine;
}

export function createApp({ config, db, log = () => undefined }: AppDeps): Express {
  const app = express();
  app.set('trust proxy', config.trustProxy);
  app.use(requestLog(log));
  app.use(helmet());
  // The Android app needs no CORS. It is for web pages, and only for the ones named here.
  if (config.corsOrigins.length > 0) {
    app.use(cors({ origin: config.corsOrigins, exposedHeaders: ['Retry-After', 'X-Request-Id'] }));
  }
  app.use(express.json({ limit: '100kb' }));

  app.get('/health', (_req, res) => {
    db.prepare('SELECT 1').get();
    res.json({ status: 'ok' });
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

  const auth = new AuthService(db, config);
  const guards = createAuthGuards(auth);

  const products = new ProductService(db, new ImageStore(config.uploadDir));
  const addresses = new AddressService(db);
  const orders = new OrderService(db, addresses, config.shippingFee);

  const reviews = new ReviewService(db);

  const v1 = Router();
  v1.use('/auth', authRoutes(auth));
  v1.use('/me/favourites', favouriteRoutes(new FavouriteService(db), guards));
  v1.use('/me', profileRoutes(auth, guards));
  v1.use(productRoutes(products));
  v1.use(reviewRoutes(reviews, guards));
  v1.use('/cart', cartRoutes(new CartService(db), guards));
  v1.use('/addresses', addressRoutes(addresses, guards));
  v1.use('/orders', orderRoutes(orders, guards));
  v1.use('/admin/products', adminProductRoutes(products, guards));
  v1.use('/admin/orders', adminOrderRoutes(orders, guards));
  v1.use('/admin/customers', adminCustomerRoutes(new CustomerService(db), guards));
  v1.use('/admin/stats', adminStatsRoutes(new StatsService(db), guards));
  v1.use('/admin/reviews', adminReviewRoutes(reviews, guards));
  app.use('/api/v1', v1);

  app.use(notFoundHandler);
  app.use(errorHandler);
  return app;
}
