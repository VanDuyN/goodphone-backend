import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { API, createTestApp, type TestContext } from '../../support/app.js';
import {
  addProduct,
  delivery,
  PASSWORD,
  placeOrder,
  signIn,
  type TestSession,
} from '../../support/factories.js';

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

const remove = (who: TestSession, password = PASSWORD) =>
  request(ctx.app).post(`${API}/me/delete`).set(who.auth).send({ password });
const finish = (id: string) =>
  ctx.db
    .prepare(
      `UPDATE orders SET status = 'completed', completed_at = created_at, payment_status = 'paid'
       WHERE id = ?`,
    )
    .run(id);
const buy = async () => {
  const body = { items: [{ productId, quantity: 1 }], note: 'Call my neighbour' };
  return (await placeOrder(ctx, body, customer)).body as { id: string; code: string };
};

describe('POST /me/delete', () => {
  it('removes the person and keeps the sale', async () => {
    const order = await buy();
    finish(order.id);
    const send = (method: 'put' | 'post', path: string, body: object) =>
      request(ctx.app)[method](`${API}${path}`).set(customer.auth).send(body);
    await send('put', `/products/${productId}/reviews/me`, { rating: 1 });
    await send('put', `/me/favourites/${productId}`, {});
    await send('put', `/cart/items/${productId}`, { quantity: 1 });

    expect((await remove(customer)).status).toBe(204);

    expect((await request(ctx.app).get(`${API}/me`).set(customer.auth)).status).toBe(401);
    const refreshed = await request(ctx.app)
      .post(`${API}/auth/refresh`)
      .send({ refreshToken: customer.refreshToken });
    expect(refreshed.status).toBe(401);

    const kept = await request(ctx.app).get(`${API}/admin/orders/${order.id}`).set(admin.auth);
    expect(kept.body).toMatchObject({
      code: order.code,
      status: 'completed',
      customer: null,
      recipientName: '',
      phone: '',
      note: '',
    });
    const everything = ctx.db
      .prepare<[], { name: string }>("SELECT name FROM sqlite_master WHERE type = 'table'")
      .all()
      .flatMap(({ name }) => ctx.db.prepare(`SELECT * FROM "${name}"`).all());
    const text = JSON.stringify(everything);
    for (const trace of [customer.id, customer.email, delivery.shippingAddress.street, 'neighbour'])
      expect(text).not.toContain(trace);

    const { body: product } = await request(ctx.app).get(`${API}/products/${productId}`);
    expect(product.ratingCount).toBe(0);
  });

  it('waits until no order is on its way', async () => {
    const { id } = await buy();
    const refused = await remove(customer);
    expect(refused.status).toBe(409);
    expect(refused.body.error.code).toBe('ORDERS_IN_PROGRESS');
    await request(ctx.app)
      .post(`${API}/orders/${id}/cancel`)
      .set(customer.auth)
      .send({ reason: 'I am moving to 12 Example Street' });
    expect((await remove(customer)).status).toBe(204);
    const { body } = await request(ctx.app).get(`${API}/admin/orders/${id}`).set(admin.auth);
    expect(JSON.stringify(body)).not.toContain('moving');
  });

  it('needs the password, and leaves admins alone', async () => {
    const wrong = await remove(customer, 'not-my-password');
    expect(wrong.status).toBe(401);
    expect(wrong.body.error.code).toBe('INVALID_CREDENTIALS');
    expect((await remove(admin)).status).toBe(403);
    for (const who of [customer, admin])
      expect((await request(ctx.app).get(`${API}/me`).set(who.auth)).status).toBe(200);
  });
});
