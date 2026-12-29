import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { migrate } from '../../../src/db/index.js';
import { API, createTestApp, type TestContext } from '../../support/app.js';
import { addProduct, placeOrder, signIn, type TestSession } from '../../support/factories.js';

let ctx: TestContext;
let admin: TestSession;
let customer: TestSession;
let productId: string;

beforeEach(async () => {
  ctx = createTestApp();
  admin = await signIn(ctx, 'admin');
  customer = await signIn(ctx);
  productId = await addProduct(ctx, admin);
});

const order = async (session?: TestSession): Promise<string> =>
  (await placeOrder(ctx, { items: [{ productId, quantity: 1 }] }, session)).body.id;
const post = (path: string, who: TestSession, body: object = {}) =>
  request(ctx.app).post(`${API}${path}`).set(who.auth).send(body);
const steps = async (id: string) => {
  const { body } = await request(ctx.app).get(`${API}/admin/orders/${id}`).set(admin.auth);
  const history = body.history as { status: string; at: string; by: string; name: string }[];
  expect(history.every(({ at }) => !Number.isNaN(Date.parse(at)))).toBe(true);
  return history.map(({ status, by, name }) => [status, by, name]);
};

/** One order that went all the way, and a guest order that an admin cancelled. */
async function twoOrders() {
  const finished = await order(customer);
  for (const from of ['pending', 'confirmed', 'shipping'])
    await post(`/admin/orders/${finished}/advance`, admin, { from });
  await post(`/orders/${finished}/confirm-received`, customer);
  const cancelled = await order();
  await post(`/admin/orders/${cancelled}/cancel`, admin, { reason: 'Nobody answers the phone' });
  return { finished, cancelled };
}

describe('order history', () => {
  it('tells who did what', async () => {
    const { finished, cancelled } = await twoOrders();
    expect(await steps(finished)).toEqual([
      ['pending', 'customer', 'Test customer'],
      ['confirmed', 'admin', 'Test admin'],
      ['shipping', 'admin', 'Test admin'],
      ['delivered', 'admin', 'Test admin'],
      ['completed', 'customer', 'Test customer'],
    ]);
    expect(await steps(cancelled)).toEqual([
      ['pending', 'guest', null],
      ['cancelled', 'admin', 'Test admin'],
    ]);
  });

  it('leaves no line for a step that was refused', async () => {
    const id = await order();
    await post(`/admin/orders/${id}/advance`, admin, { from: 'shipping' });
    expect(await steps(id)).toHaveLength(1);
  });

  it('is not shown to customers', async () => {
    const id = await order(customer);
    const { body } = await request(ctx.app).get(`${API}/orders/${id}`).set(customer.auth);
    expect(body).not.toHaveProperty('history');
  });

  it('is filled in for older orders from their dates', async () => {
    const { finished, cancelled } = await twoOrders();
    ctx.db.exec('DROP TABLE order_events; DELETE FROM schema_migrations WHERE id = 10');
    migrate(ctx.db);
    expect(await steps(finished)).toEqual([
      ['pending', 'customer', 'Test customer'],
      ['confirmed', 'admin', null],
      ['shipping', 'admin', null],
      ['delivered', 'admin', null],
      ['completed', null, null],
    ]);
    expect(await steps(cancelled)).toEqual([
      ['pending', 'guest', null],
      ['cancelled', 'admin', null],
    ]);
  });
});

describe('an order that was delivered long ago', () => {
  const inDays = (days: number) => new Date(Date.now() + days * 86_400_000);

  it('is completed without the customer, and only once', async () => {
    const id = await order(customer);
    for (const from of ['pending', 'confirmed', 'shipping'])
      await post(`/admin/orders/${id}/advance`, admin, { from });
    const onItsWay = await order(customer);

    expect(ctx.services.orders.completeDelivered(7, inDays(6.9))).toBe(0);
    expect(ctx.services.orders.completeDelivered(7, inDays(7.1))).toBe(1);
    expect(ctx.services.orders.completeDelivered(7, inDays(7.1))).toBe(0);

    expect((await steps(id)).at(-1)).toEqual(['completed', null, null]);
    expect(await steps(onItsWay)).toHaveLength(1);
    const { body } = await request(ctx.app).get(`${API}/orders/${id}`).set(customer.auth);
    expect(body).toMatchObject({ status: 'completed', payment: { status: 'paid' } });
    const product = await request(ctx.app).get(`${API}/products/${productId}`);
    expect(product.body.sold).toBe(1);
  });
});
