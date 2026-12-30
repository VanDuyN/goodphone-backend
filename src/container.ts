import type { Config } from './config.js';
import { createQueries, createTransact, type Db } from './db/index.js';
import type { Logger } from 'pino';
import { ImageStore } from './lib/images.js';
import { createLogMailer, createSmtpMailer, type SendMail } from './lib/mailer.js';
import { EmailChangeService } from './modules/account/email-change.js';
import { AccountService } from './modules/account/service.js';
import { AddressRepository } from './modules/addresses/repository.js';
import { AddressService } from './modules/addresses/service.js';
import { UserRepository } from './modules/auth/repository.js';
import { AuthService } from './modules/auth/service.js';
import { CartRepository } from './modules/cart/repository.js';
import { CartService } from './modules/cart/service.js';
import { ChatHub } from './modules/chat/hub.js';
import { ChatRepository } from './modules/chat/repository.js';
import { ChatService } from './modules/chat/service.js';
import { CustomerRepository } from './modules/customers/repository.js';
import { CustomerService } from './modules/customers/service.js';
import { DiscountRepository } from './modules/discounts/repository.js';
import { DiscountService } from './modules/discounts/service.js';
import { FavouriteRepository } from './modules/favourites/repository.js';
import { FavouriteService } from './modules/favourites/service.js';
import { MailRepository } from './modules/mail-queue/repository.js';
import { MailQueue } from './modules/mail-queue/service.js';
import { OneTimeCodeRepository } from './modules/one-time-codes/repository.js';
import { OneTimeCodes } from './modules/one-time-codes/service.js';
import { CheckoutService } from './modules/orders/checkout.js';
import { ReturnService } from './modules/orders/returns.js';
import { OrderMailer } from './modules/orders/mails.js';
import { OrderRepository } from './modules/orders/repository.js';
import { OrderService } from './modules/orders/service.js';
import { PasswordResetService } from './modules/password-reset/service.js';
import { ProductRepository } from './modules/products/repository.js';
import { ProductService } from './modules/products/service.js';
import { ReviewRepository } from './modules/reviews/repository.js';
import { ReviewService } from './modules/reviews/service.js';
import { StockAlertRepository } from './modules/stock-alerts/repository.js';
import { StockAlertService } from './modules/stock-alerts/service.js';
import { StatsRepository } from './modules/stats/repository.js';
import { StatsService } from './modules/stats/service.js';

export type Container = ReturnType<typeof createContainer>;

interface Parts {
  config: Config;
  db: Db;
  logger: Logger;
  /** Undefined for a server without mail settings, and for commands: those write to nobody. */
  sendMail: SendMail | undefined;
}

/** The way to send mail that the settings ask for. */
export function createMailer(config: Config, logger: Logger): SendMail | undefined {
  if (config.mail) return createSmtpMailer(config.mail.smtpUrl, config.mail.from);
  return config.env === 'production' ? undefined : createLogMailer(logger);
}

/** The one place where services and repositories are built and handed to each other. */
export function createContainer({ config, db, logger, sendMail }: Parts) {
  const transact = createTransact(db);
  const queries = createQueries(db);
  const carts = new CartRepository(queries);

  const auth = new AuthService(new UserRepository(queries), transact, config);
  const codes = new OneTimeCodes(new OneTimeCodeRepository(queries), transact, config.jwtSecret);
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
  const discounts = new DiscountService(new DiscountRepository(queries), transact);
  const mailQueue = new MailQueue(new MailRepository(queries), sendMail, logger);
  const orderMailer = new OrderMailer(auth, mailQueue, config.shopEmail);
  const orderRepository = new OrderRepository(queries);
  const orders = new OrderService(
    orderRepository,
    products,
    discounts,
    transact,
    config.returnDays,
    (order) => {
      orderMailer.send(order);
    },
  );
  const customers = new CustomerService(new CustomerRepository(queries), auth);
  const reviews = new ReviewService(new ReviewRepository(queries), products, transact);

  return {
    account: new AccountService(auth, orders, reviews, transact),
    addresses,
    auth,
    cart,
    chat: new ChatService(new ChatRepository(queries), customers, new ChatHub(), transact),
    checkout: new CheckoutService(
      orders,
      orderRepository,
      products,
      cart,
      addresses,
      discounts,
      transact,
      config.shippingFee,
    ),
    customers,
    discounts,
    emailChange: new EmailChangeService(codes, auth, mailQueue, sendMail, transact, logger),
    favourites: new FavouriteService(new FavouriteRepository(queries), products),
    mailQueue,
    orders,
    passwordResets: new PasswordResetService(codes, auth, sendMail, logger),
    products,
    returns: new ReturnService(
      orders,
      orderRepository,
      products,
      transact,
      config.returnDays,
      (order) => {
        orderMailer.sendReturn(order);
      },
    ),
    reviews,
    stockAlerts: new StockAlertService(
      new StockAlertRepository(queries),
      products,
      mailQueue,
      transact,
    ),
    stats: new StatsService(new StatsRepository(queries), products),
  };
}
