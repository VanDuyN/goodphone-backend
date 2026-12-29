import type { Container } from '../../src/container.js';
import type { AuthService, Role, UserRow } from '../../src/modules/auth/index.js';
import type { OrderStatus } from '../../src/modules/orders/index.js';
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

async function ensureUser(auth: AuthService, account: SeedAccount, role: Role): Promise<UserRow> {
  const existing = auth.findByEmail(account.email);
  if (existing) {
    if (existing.role !== role) throw new Error(`${account.email} exists but is not a ${role}`);
    return existing;
  }
  const created = await auth.createAccount(
    {
      ...account,
      firstName: 'Demo',
      lastName: role === 'admin' ? 'Admin' : 'Customer',
      phone: role === 'admin' ? '0900000001' : '0900000002',
    },
    role,
  );
  if (!created) throw new Error(`${account.email} was registered in the meantime`);
  return created;
}

const anyOrder = {
  maxAmount: null,
  minSubtotal: 0,
  startsOn: null,
  endsOn: null,
  maxUses: null,
  oncePerCustomer: false,
  isActive: true,
};

/**
 * Fills an empty shop: two accounts, phones with drawn pictures, two discount codes, one address and
 * an order in each state. A shop that already has products is left as it is.
 */
export async function seed(
  { addresses, auth, checkout, discounts, orders, products, returns, reviews }: Container,
  accounts: { admin: SeedAccount; customer: SeedAccount },
): Promise<{ products: number; orders: number }> {
  const admin = await ensureUser(auth, accounts.admin, 'admin');
  const customer = await ensureUser(auth, accounts.customer, 'customer');

  if (!products.isEmpty()) return { products: 0, orders: 0 };

  const ids: string[] = [];
  for (const { product, hue, lenses } of catalogue) {
    ids.push((await products.create(admin, product, drawPhone(hue, lenses))).id);
  }

  addresses.saveAsDefault(customer.id, place);

  discounts.create({
    ...anyOrder,
    code: 'DEMO10',
    kind: 'percent',
    value: 10,
    maxAmount: 500_000,
  });
  discounts.create({
    ...anyOrder,
    code: 'DEMO200K',
    kind: 'amount',
    value: 200_000,
    minSubtotal: 5_000_000,
  });

  const order = (user: UserRow | undefined, name: string, stop: OrderStatus, index: number) => {
    const created = checkout.create(user, {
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
  reviews.save(ids[3] ?? '', customer.id, {
    rating: 4,
    comment: 'Sample review: arrived on time, the battery lasts two days.',
  });
  order(customer, 'Demo Customer', 'delivered', 6);
  const faulty = order(customer, 'Demo Customer', 'delivered', 5);
  returns.request(customer, faulty, 'Sample of a return: the speaker crackles');
  order(customer, 'Demo Customer', 'shipping', 9);
  order(undefined, 'Demo Guest', 'confirmed', 0);
  order(customer, 'Demo Customer', 'pending', 12);
  const unwanted = order(customer, 'Demo Customer', 'pending', 1);
  orders.cancelAsCustomer(customer, unwanted, 'Sample of a cancelled order');

  return { products: ids.length, orders: 7 };
}
