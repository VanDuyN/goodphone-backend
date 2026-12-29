import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { API, createTestApp, type TestContext } from '../../support/app.js';
import { addProduct, placeOrder, signIn, type TestSession } from '../../support/factories.js';

const reason = 'The customer asked us to stop';

let ctx: TestContext;
let admin: TestSession;
let customer: TestSession;
let productId: string;

beforeEach(async () => {
  ctx = createTestApp();
  admin = await signIn(ctx, 'admin');
  customer = await signIn(ctx);
  productId = await addProduct(ctx, admin, { stock: 10 });
});

const order = async (session?: TestSession, extra: object = {}) =>
  (await placeOrder(ctx, { items: [{ productId, quantity: 2 }], ...extra }, session)).body as {
    id: string;
    code: string;
  };
const post = (id: string, action: string, body: object, who = admin) =>
  request(ctx.app).post(`${API}/admin/orders/${id}/${action}`).set(who.auth).send(body);
const advance = (id: string, from: string) => post(id, 'advance', { from });
const figures = async () => {
  const { stock, sold } = (await request(ctx.app).get(`${API}/products/${productId}`)).body;
  return { stock, sold };
};
const list = (query = '') => request(ctx.app).get(`${API}/admin/orders${query}`).set(admin.auth);
const ids = async (query: string) =>
  (await list(query)).body.items.map((item: { id: string }) => item.id);

describe('admin orders', () => {
  it('are closed to visitors and customers', async () => {
    const { id } = await order(customer);
    const paths = [
      ['get', ''],
      ['get', `/${id}`],
      ['post', `/${id}/advance`],
      ['post', `/${id}/cancel`],
    ] as const;
    for (const [method, path] of paths) {
      const url = `${API}/admin/orders${path}`;
      expect((await request(ctx.app)[method](url)).status).toBe(401);
      expect((await request(ctx.app)[method](url).set(customer.auth)).status).toBe(403);
    }
  });

  it('walk through every status until the customer confirms', async () => {
    const { id } = await order(customer);
    const steps = [
      ['pending', 'confirmed', 'confirmedAt'],
      ['confirmed', 'shipping', 'shippedAt'],
      ['shipping', 'delivered', 'deliveredAt'],
    ] as const;
    for (const [from, to, time] of steps) {
      expect(await figures()).toEqual({ stock: 8, sold: 0 });
      const res = await advance(id, from);
      expect(res.status).toBe(200);
      expect(res.body.status).toBe(to);
      expect(res.body[time]).not.toBeNull();
    }
    expect(await figures()).toEqual({ stock: 8, sold: 2 });

    const done = await request(ctx.app)
      .post(`${API}/orders/${id}/confirm-received`)
      .set(customer.auth);
    expect(done.body).toMatchObject({ status: 'completed', payment: { status: 'paid' } });
    expect(await figures()).toEqual({ stock: 8, sold: 2 });

    const final = await request(ctx.app).get(`${API}/admin/orders/${id}`).set(admin.auth);
    expect(final.body).toMatchObject({ nextStatus: null, allowedActions: [] });
    expect((await advance(id, 'completed')).status).toBe(409);
    expect((await post(id, 'cancel', { reason })).status).toBe(409);
  });

  it('finish guest orders without a delivered step', async () => {
    const { id } = await order();
    await advance(id, 'pending');
    const shipping = await advance(id, 'confirmed');
    expect(shipping.body).toMatchObject({ customer: null, nextStatus: 'completed' });
    expect((await advance(id, 'shipping')).body.status).toBe('completed');
    expect(await figures()).toEqual({ stock: 8, sold: 2 });
  });

  it('do not skip a step when the button is pressed twice', async () => {
    const { id } = await order(customer);
    expect((await advance(id, 'pending')).status).toBe(200);
    const second = await advance(id, 'pending');
    expect(second.status).toBe(409);
    expect(second.body.error.code).toBe('INVALID_STATUS_CHANGE');
    expect((await list()).body.items[0].status).toBe('confirmed');
  });

  it('undo stock and sales when a delivered order is cancelled', async () => {
    const { id } = await order(customer);
    for (const from of ['pending', 'confirmed', 'shipping']) await advance(id, from);
    expect((await post(id, 'cancel', { reason: 'short' })).status).toBe(400);
    const res = await post(id, 'cancel', { reason });
    expect(res.body).toMatchObject({ status: 'cancelled', cancelledBy: 'admin' });
    expect(await figures()).toEqual({ stock: 10, sold: 0 });
  });

  it('list everybody, with search and tabs', async () => {
    const mine = await order(customer);
    const guest = await order(undefined, { recipientName: 'Trần Đức', phone: '0987654321' });
    await post(guest.id, 'cancel', { reason });

    const all = (await list()).body;
    expect(all.pagination.total).toBe(2);
    expect(all.items[1]).toMatchObject({
      customer: { id: customer.id, email: customer.email },
      nextStatus: 'confirmed',
      allowedActions: ['cancel', 'advance'],
      itemCount: 2,
    });
    expect(await ids('?group=active')).toEqual([mine.id]);
    expect(await ids('?q=tran duc')).toEqual([guest.id]);
    expect(await ids('?q=98765')).toEqual([guest.id]);
    expect(await ids(`?q=${mine.code.toLowerCase()}`)).toEqual([mine.id]);
    expect(await ids('?q=%25')).toEqual([]);
    expect((await list('?status=nope')).status).toBe(400);
  });
});
