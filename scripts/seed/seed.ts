import { randomUUID } from 'node:crypto';
import type { Config } from '../../src/config.js';
import type { Db } from '../../src/db/index.js';
import { ImageStore } from '../../src/lib/images.js';
import { hashPassword } from '../../src/lib/password.js';
import { AddressService } from '../../src/modules/addresses/service.js';
import { UserRepository, type Role, type UserRow } from '../../src/modules/auth/repository.js';
import { OrderService } from '../../src/modules/orders/service.js';
import type { OrderStatus } from '../../src/modules/orders/status.js';
import { ReviewService } from '../../src/modules/reviews/service.js';
import { ProductService } from '../../src/modules/products/service.js';
import { catalogue } from './catalogue.js';
import { drawPhone } from './placeholder-image.js';

export interface SeedAccount {
  email: string;
  password: string;
}

const place = {
  street: '12 Example Street',
  ward: 'Ward 1',
  district: 'District 1',
  city: 'TP. Hồ Chí Minh',
};

async function ensureUser(
  users: UserRepository,
  account: SeedAccount,
  role: Role,
): Promise<UserRow> {
  const existing = users.findByEmail(account.email);
  if (existing) {
    if (existing.role !== role) throw new Error(`${account.email} exists but is not a ${role}`);
    return existing;
  }
  const now = new Date().toISOString();
  const user: UserRow = {
    id: randomUUID(),
    email: account.email,
    password_hash: await hashPassword(account.password),
    first_name: 'Demo',
    last_name: role === 'admin' ? 'Admin' : 'Customer',
    phone: role === 'admin' ? '0900000001' : '0900000002',
    role,
    token_version: 0,
    created_at: now,
    updated_at: now,
  };
  users.insert(user);
  return user;
}

/**
 * Fills an empty shop: two accounts, phones with drawn pictures, one address and
 * an order in each state. A shop that already has products is left as it is.
 */
export async function seed(
  db: Db,
  config: Config,
  accounts: { admin: SeedAccount; customer: SeedAccount },
): Promise<{ products: number; orders: number }> {
  const users = new UserRepository(db);
  const admin = await ensureUser(users, accounts.admin, 'admin');
  const customer = await ensureUser(users, accounts.customer, 'customer');

  const hasProducts = db.prepare('SELECT 1 FROM products LIMIT 1').get() !== undefined;
  if (hasProducts) return { products: 0, orders: 0 };

  const products = new ProductService(db, new ImageStore(config.uploadDir));
  const ids: string[] = [];
  for (const { product, hue, lenses } of catalogue) {
    ids.push((await products.create(product, drawPhone(hue, lenses))).id);
  }

  const addresses = new AddressService(db);
  addresses.saveAsDefault(customer.id, place);

  const orders = new OrderService(db, addresses, config.shippingFee);
  const order = (user: UserRow | undefined, name: string, stop: OrderStatus, index: number) => {
    const created = orders.create(user, {
      items: [{ productId: ids[index] ?? '', quantity: 1 }],
      recipientName: name,
      phone: user?.phone ?? '0900000003',
      shippingAddress: place,
      note: '',
      paymentMethod: 'cod',
      saveAddress: false,
    });
    let status: OrderStatus = created.status;
    while (status !== stop) status = orders.advance(admin, created.id, status).status;
    return created.id;
  };

  order(customer, 'Demo Customer', 'completed', 3);
  new ReviewService(db).save(ids[3] ?? '', customer.id, {
    rating: 4,
    comment: 'Sample review: arrived on time, the battery lasts two days.',
  });
  order(customer, 'Demo Customer', 'delivered', 6);
  order(customer, 'Demo Customer', 'shipping', 9);
  order(undefined, 'Demo Guest', 'confirmed', 0);
  order(customer, 'Demo Customer', 'pending', 12);
  const unwanted = order(customer, 'Demo Customer', 'pending', 1);
  orders.cancelAsCustomer(customer, unwanted, 'Sample of a cancelled order');

  return { products: ids.length, orders: 6 };
}
