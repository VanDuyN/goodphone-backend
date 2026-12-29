import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { API, createTestApp, type TestContext } from '../../support/app.js';
import {
  addProduct,
  PASSWORD,
  placeOrder,
  signIn,
  type TestSession,
} from '../../support/factories.js';

let ctx: TestContext;
let admin: TestSession;
let customer: TestSession;
let productId: string;
let id: string;

const reason = 'The screen flickers all day';

const advance = async (steps: string[]) => {
  for (const from of steps) {
    await request(ctx.app)
      .post(`${API}/admin/orders/${id}/advance`)
      .set(admin.auth)
      .send({ from })
      .expect(200);
  }
};
const deliver = () => advance(['pending', 'confirmed', 'shipping']);
const ask = (who = customer) =>
  request(ctx.app).post(`${API}/orders/${id}/return`).set(who.auth).send({ reason });
const decide = (step: string, body: object = {}) =>
  request(ctx.app).post(`${API}/admin/orders/${id}/return/${step}`).set(admin.auth).send(body);
const product = async () => (await request(ctx.app).get(`${API}/products/${productId}`)).body;
const mine = async () =>
  (await request(ctx.app).get(`${API}/orders/${id}`).set(customer.auth)).body;

const openReturns = async () =>
  (await request(ctx.app).get(`${API}/admin/stats`).set(admin.auth)).body.openReturns;

beforeEach(async () => {
  ctx = createTestApp();
  admin = await signIn(ctx, 'admin');
  customer = await signIn(ctx);
  productId = await addProduct(ctx, admin, { stock: 5 });
  id = (await placeOrder(ctx, { items: [{ productId, quantity: 2 }] }, customer)).body.id;
});

describe('sending an order back', () => {
  it('goes from the request to the refund', async () => {
    await deliver();
    expect((await mine()).allowedActions).toContain('request_return');

    const asked = await ask();
    expect(asked.status).toBe(200);
    expect(asked.body).toMatchObject({
      status: 'completed',
      payment: { status: 'paid' },
      allowedActions: [],
      return: { status: 'requested', reason, answer: null, decidedAt: null, refundedAt: null },
    });

    const open = await request(ctx.app)
      .get(`${API}/admin/orders?returnStatus=requested`)
      .set(admin.auth);
    expect(open.body.items).toHaveLength(1);
    expect(open.body.items[0].allowedActions).toEqual(['accept_return', 'reject_return']);

    expect(await openReturns()).toEqual({ requested: 1, accepted: 0 });
    expect((await decide('refund', { restock: true })).status).toBe(409);
    expect((await decide('accept')).body.allowedActions).toEqual(['refund_return']);
    expect(await openReturns()).toEqual({ requested: 0, accepted: 1 });
    const refunded = await decide('refund', { restock: true });
    expect(refunded.body).toMatchObject({
      status: 'completed',
      payment: { status: 'refunded' },
      allowedActions: [],
      return: { status: 'refunded' },
    });
    expect(await openReturns()).toEqual({ requested: 0, accepted: 0 });
    expect(await product()).toMatchObject({ stock: 5, sold: 0 });

    const again = await decide('refund', { restock: true });
    expect(again.body.error.code).toBe('RETURN_NOT_POSSIBLE');
    expect((await product()).stock).toBe(5);
  });

  it('leaves a broken phone out of the stock, and the sale out of every figure', async () => {
    const revenue = async () => {
      const day = new Date(Date.now() + 7 * 3_600_000).toISOString().slice(0, 10);
      const { body } = await request(ctx.app)
        .get(`${API}/admin/stats/sales?from=${day}&to=${day}`)
        .set(admin.auth);
      return body as { revenue: number; topProducts: unknown[] };
    };
    const spent = async () => {
      const { body } = await request(ctx.app)
        .get(`${API}/admin/customers/${customer.id}`)
        .set(admin.auth);
      return (body as { totalSpent: number }).totalSpent;
    };
    await deliver();
    await ask();
    expect(await spent()).toBeGreaterThan(0);
    expect((await revenue()).topProducts).toHaveLength(1);
    await decide('accept');
    await decide('refund', { restock: false });
    expect(await product()).toMatchObject({ stock: 3, sold: 0 });
    expect(await revenue()).toMatchObject({ revenue: 0, topProducts: [] });
    expect(await spent()).toBe(0);
  });

  it('can be refused with a reason, once', async () => {
    await deliver();
    ctx.mails.length = 0;
    await ask();
    expect(ctx.mails).toEqual([]);
    const answer = 'The glass was broken by a fall';
    expect((await decide('reject', { reason: answer })).body.return).toMatchObject({
      status: 'rejected',
      answer,
    });
    expect(ctx.mails).toHaveLength(1);
    expect(ctx.mails[0]?.text).toContain(answer);
    expect((await decide('accept')).status).toBe(409);
    expect((await mine()).allowedActions).toEqual([]);
    expect((await ask()).body.error.code).toBe('RETURN_NOT_POSSIBLE');
  });

  it('needs a delivered order of the customer, not older than seven days', async () => {
    expect((await ask()).status).toBe(409);
    expect((await decide('accept')).status).toBe(409);
    await deliver();
    expect((await ask(await signIn(ctx))).status).toBe(404);

    const setDelivered = (days: number) =>
      ctx.db
        .prepare('UPDATE orders SET delivered_at = ?')
        .run(new Date(Date.now() - days * 86_400_000).toISOString());
    setDelivered(7.1);
    expect((await mine()).allowedActions).not.toContain('request_return');
    expect((await ask()).status).toBe(409);
    expect((await mine()).status).toBe('delivered');
    setDelivered(6.9);
    expect((await ask()).status).toBe(200);
  });

  it('has to be over before the account is closed, which forgets the reason', async () => {
    const close = () =>
      request(ctx.app).post(`${API}/me/delete`).set(customer.auth).send({ password: PASSWORD });
    await deliver();
    await ask();
    expect((await close()).body.error.code).toBe('ORDERS_IN_PROGRESS');
    await decide('accept');
    expect((await close()).status).toBe(409);
    await decide('refund', { restock: true });
    expect((await close()).status).toBe(204);
    const { body } = await request(ctx.app).get(`${API}/admin/orders/${id}`).set(admin.auth);
    expect(body.return).toMatchObject({ status: 'refunded', reason: '' });
  });
});
