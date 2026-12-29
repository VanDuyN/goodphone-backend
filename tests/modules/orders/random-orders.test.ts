import { describe, expect, it } from 'vitest';
import { ApiError } from '../../../src/lib/errors.js';
import { createOrderSchema } from '../../../src/modules/orders/schemas.js';
import { createTestApp } from '../../support/app.js';
import { addProduct, delivery, signIn } from '../../support/factories.js';
import { randomFrom } from '../../support/random.js';

const STEPS = 600;
const STOCK = 40;
const PRODUCTS = 4;
const MAX_USES = 15;

/** Any refusal is fine here. Anything else that is thrown is a bug. */
function attempt(action: () => unknown) {
  try {
    action();
  } catch (error) {
    if (!(error instanceof ApiError) || error.status >= 500) throw error;
  }
}

describe('any mix of orders, cancellations, deliveries and returns', () => {
  it.each([1, 2, 3, 4, 5])('keeps stock, sales and discounts right (seed %i)', async (seed) => {
    const { below, pick } = randomFrom(seed);
    const ctx = createTestApp();
    const { checkout, orders, returns, cart, auth, discounts } = ctx.services;
    const adminSession = await signIn(ctx, 'admin');
    const sessions = [adminSession, await signIn(ctx), await signIn(ctx)];
    const [admin, ...customers] = sessions.map(({ email }) => {
      const user = auth.findByEmail(email);
      if (!user) throw new Error('no such account');
      return user;
    });
    if (!admin) throw new Error('no admin');

    const ids: string[] = [];
    for (let i = 0; i < PRODUCTS; i++) {
      ids.push(await addProduct(ctx, adminSession, { price: 1_000_003 * (i + 1), stock: STOCK }));
    }
    discounts.create({
      code: 'RANDOM',
      kind: 'percent',
      value: 7,
      maxAmount: 100_000,
      minSubtotal: 2_000_000,
      startsOn: null,
      endsOn: null,
      maxUses: MAX_USES,
      oncePerCustomer: false,
      isActive: true,
    });
    const orderIds = () => ctx.db.prepare('SELECT id FROM orders').pluck().all() as string[];

    // Most orders are not in a state where a return can go on, so look for one that is.
    const oneWhere = (condition: string) => {
      const found = ctx.db.prepare(`SELECT id FROM orders WHERE ${condition}`).pluck().all();
      return pick([...(found as string[]), 'no such order']);
    };
    const oneDelivered = () => oneWhere('delivered_at IS NOT NULL');
    const oneToReturn = () => oneWhere(`return_status IN ('requested', 'accepted')`);

    const advance = () => {
      const id = pick(orderIds());
      orders.advance(admin, id, orders.getForAdmin(id).status);
    };
    // Listed more than once: happens more often.
    const steps = [
      () => {
        const items = ids
          .filter(() => below(2) === 1)
          .map((productId) => ({ productId, quantity: 1 + below(4) }));
        const input = { ...delivery, items, discountCode: below(2) ? 'RANDOM' : undefined };
        if (items.length === 0) return;
        checkout.create(pick([undefined, ...customers]), createOrderSchema.parse(input));
      },
      () => {
        const customer = pick(customers);
        const productId = pick(ids);
        cart.add(customer.id, { productId, quantity: 1 + below(3) });
        const input = { ...delivery, cartProductIds: [productId] };
        checkout.create(customer, createOrderSchema.parse(input));
      },
      advance,
      advance,
      advance,
      () => orders.advance(admin, pick(orderIds()), pick(['pending', 'confirmed', 'shipping'])),
      () => orders.cancelAsAdmin(admin, pick(orderIds()), 'cancelled by chance'),
      () => orders.cancelAsCustomer(pick(customers), pick(orderIds()), 'cancelled by chance'),
      () => orders.confirmReceived(pick(customers), pick(orderIds())),
      () => returns.request(pick(customers), oneDelivered(), 'returned by chance'),
      () => returns.request(pick(customers), oneDelivered(), 'returned by chance'),
      () => returns.accept(oneToReturn()),
      () => returns.accept(oneToReturn()),
      () => returns.reject(pick(orderIds()), 'refused by chance'),
      () => returns.refund(oneToReturn(), true),
      () => returns.refund(oneToReturn(), true),
    ];

    const first = { ...delivery, items: ids.map((productId) => ({ productId, quantity: 1 })) };
    checkout.create(undefined, createOrderSchema.parse(first));

    for (let step = 0; step < STEPS; step++) {
      const action = pick(steps);
      attempt(action);

      const rows = ctx.db
        .prepare(
          `SELECT p.stock, p.sold,
             COALESCE(SUM(i.quantity) FILTER (WHERE o.status <> 'cancelled' AND o.refunded_at IS NULL), 0) AS taken,
             COALESCE(SUM(i.quantity) FILTER (WHERE o.status IN ('delivered', 'completed') AND o.refunded_at IS NULL), 0) AS delivered
           FROM products p
           LEFT JOIN order_items i ON i.product_id = p.id
           LEFT JOIN orders o ON o.id = i.order_id
           GROUP BY p.id`,
        )
        .all() as { stock: number; sold: number; taken: number; delivered: number }[];
      for (const { stock, sold, taken, delivered } of rows) {
        expect({ step, stock, sold }).toEqual({ step, stock: STOCK - taken, sold: delivered });
        expect(stock).toBeGreaterThanOrEqual(0);
      }
    }

    const uses = ctx.db.prepare(
      `SELECT d.times_used AS counted,
         (SELECT COUNT(*) FROM orders WHERE discount_code = d.code AND status <> 'cancelled') AS real
       FROM discounts d`,
    );
    const { counted, real } = uses.get() as { counted: number; real: number };
    expect(counted).toBe(real);
    expect(counted).toBeLessThanOrEqual(MAX_USES);

    const wrongTotals = ctx.db.prepare(
      `SELECT COUNT(*) FROM orders o WHERE total <> subtotal - discount + shipping_fee
         OR subtotal <> (SELECT SUM(unit_price * quantity) FROM order_items WHERE order_id = o.id)`,
    );
    expect(wrongTotals.pluck().get()).toBe(0);
    // Otherwise the run proved little.
    const statuses = ctx.db.prepare('SELECT DISTINCT status FROM orders').pluck().all();
    expect(statuses).toEqual(expect.arrayContaining(['cancelled', 'completed']));
    expect(counted).toBeGreaterThan(0);
    const refunds = ctx.db.prepare('SELECT COUNT(*) FROM orders WHERE refunded_at IS NOT NULL');
    expect(refunds.pluck().get()).toBeGreaterThan(0);
  });
});
