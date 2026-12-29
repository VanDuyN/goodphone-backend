import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { API, createTestApp, type TestContext } from '../support/app.js';
import { addProduct, PASSWORD, placeOrder, signIn } from '../support/factories.js';

let ctx: TestContext;

beforeEach(() => {
  ctx = createTestApp({ TRUST_PROXY: '1' });
});

const login = (email: string, password: string, address = '203.0.113.1') =>
  request(ctx.app)
    .post(`${API}/auth/login`)
    .set('X-Forwarded-For', address)
    .send({ email, password });

describe('rate limits', () => {
  it('stop password guessing without locking out the owner', async () => {
    const { email } = await signIn(ctx);
    const other = await signIn(ctx);
    for (let attempt = 0; attempt < 10; attempt++) {
      expect((await login(email, 'wrong-password')).status).toBe(401);
    }
    const refused = await login(email.toUpperCase(), PASSWORD);
    expect(refused.status).toBe(429);
    expect(refused.body.error.code).toBe('TOO_MANY_REQUESTS');
    expect(Number(refused.headers['retry-after'])).toBeGreaterThan(0);

    expect((await login(other.email, PASSWORD)).status).toBe(200);
    expect((await login(email, PASSWORD, '203.0.113.2')).status).toBe(200);
  });

  it('do not count sign-ins that work', async () => {
    const { email } = await signIn(ctx);
    for (let attempt = 0; attempt < 12; attempt++) {
      expect((await login(email, PASSWORD)).status).toBe(200);
    }
  });

  it('stop guessing the current password with a borrowed phone', async () => {
    const { auth } = await signIn(ctx);
    const change = () =>
      request(ctx.app)
        .post(`${API}/me/password`)
        .set(auth)
        .send({ currentPassword: 'wrong-password', newPassword: 'another-password' });
    for (let attempt = 0; attempt < 10; attempt++) expect((await change()).status).not.toBe(429);
    expect((await change()).status).toBe(429);
  });

  it('stop guessing order codes', async () => {
    const lookup = () =>
      request(ctx.app).post(`${API}/orders/lookup`).send({ code: 'GP-NONE', phone: '0912345678' });
    for (let attempt = 0; attempt < 30; attempt++) expect((await lookup()).status).toBe(404);
    expect((await lookup()).status).toBe(429);
  });

  it('cap guest orders, but not those of customers', async () => {
    const admin = await signIn(ctx, 'admin');
    const customer = await signIn(ctx);
    const productId = await addProduct(ctx, admin, { stock: 100 });
    const order = { items: [{ productId, quantity: 1 }] };
    for (let count = 0; count < 20; count++) {
      expect((await placeOrder(ctx, order)).status).toBe(201);
    }
    expect((await placeOrder(ctx, order)).status).toBe(429);
    expect((await placeOrder(ctx, order, customer)).status).toBe(201);
  });
});
