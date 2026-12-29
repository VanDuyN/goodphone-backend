import type { Config } from './config.js';
import { createQueries, createTransact, type Db } from './db/index.js';
import { ImageStore } from './lib/images.js';
import { AccountService } from './modules/account/service.js';
import { AddressRepository } from './modules/addresses/repository.js';
import { AddressService } from './modules/addresses/service.js';
import { UserRepository } from './modules/auth/repository.js';
import { AuthService } from './modules/auth/service.js';
import { CartRepository } from './modules/cart/repository.js';
import { CartService } from './modules/cart/service.js';
import { CustomerRepository } from './modules/customers/repository.js';
import { CustomerService } from './modules/customers/service.js';
import { FavouriteRepository } from './modules/favourites/repository.js';
import { FavouriteService } from './modules/favourites/service.js';
import { OrderRepository } from './modules/orders/repository.js';
import { OrderService } from './modules/orders/service.js';
import { ProductRepository } from './modules/products/repository.js';
import { ProductService } from './modules/products/service.js';
import { ReviewRepository } from './modules/reviews/repository.js';
import { ReviewService } from './modules/reviews/service.js';
import { StatsRepository } from './modules/stats/repository.js';
import { StatsService } from './modules/stats/service.js';

export type Container = ReturnType<typeof createContainer>;

/** The one place where services and repositories are built and handed to each other. */
export function createContainer({ config, db }: { config: Config; db: Db }) {
  const transact = createTransact(db);
  const queries = createQueries(db);
  const carts = new CartRepository(queries);

  const auth = new AuthService(new UserRepository(queries), transact, config);
  const addresses = new AddressService(new AddressRepository(queries), transact);
  const products = new ProductService(
    new ProductRepository(queries),
    new ImageStore(config.uploadDir),
    transact,
    (productId) => {
      carts.removeFromAll(productId);
    },
  );
  const cart = new CartService(carts, products, transact);
  const orders = new OrderService(
    new OrderRepository(queries),
    products,
    cart,
    addresses,
    transact,
    config.shippingFee,
  );
  const reviews = new ReviewService(new ReviewRepository(queries), products, transact);

  return {
    account: new AccountService(auth, orders, reviews, transact),
    addresses,
    auth,
    cart,
    customers: new CustomerService(new CustomerRepository(queries)),
    favourites: new FavouriteService(new FavouriteRepository(queries), products),
    orders,
    products,
    reviews,
    stats: new StatsService(new StatsRepository(queries), products),
  };
}
