import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { API, createTestApp, type TestContext } from '../../support/app.js';
import { addProduct, signIn, type TestSession } from '../../support/factories.js';

let ctx: TestContext;
let admin: TestSession;
let customer: TestSession;
let productId: string;

beforeEach(async () => {
  ctx = createTestApp();
  admin = await signIn(ctx, 'admin');
  customer = await signIn(ctx);
  productId = await addProduct(ctx, admin, { name: 'Phone A', stock: 0 });
});

const alert = (method: 'put' | 'delete', id = productId, who = customer) =>
  request(ctx.app)[method](`${API}/me/stock-alerts/${id}`).set(who.auth);
const waiting = async () =>
  (await request(ctx.app).get(`${API}/me/stock-alerts`).set(customer.auth)).body.productIds;
const change = (body: object) =>
  request(ctx.app).patch(`${API}/admin/products/${productId}`).set(admin.auth).send(body);
const send = async () => {
  const mails = ctx.services.stockAlerts.sendDue();
  await ctx.services.mailQueue.deliver();
  return mails;
};

describe('stock alerts', () => {
  it('send one mail to everybody who waits once the phone is back', async () => {
    const other = await signIn(ctx);
    expect((await alert('put')).status).toBe(204);
    expect((await alert('put')).status).toBe(204);
    await alert('put', productId, other);
    expect(await waiting()).toEqual([productId]);
    expect(await send()).toBe(0);

    await change({ stock: 2 });
    expect(await send()).toBe(2);
    expect(ctx.mails.map((mail) => mail.to).sort()).toEqual([customer.email, other.email].sort());
    expect(ctx.mails[0]?.subject).toContain('Phone A');
    expect(await waiting()).toEqual([]);
    expect(await send()).toBe(0);
  });

  it('can be taken back', async () => {
    await alert('put');
    expect((await alert('delete')).status).toBe(204);
    expect((await alert('delete')).status).toBe(204);
    await change({ stock: 2 });
    expect(await send()).toBe(0);
  });

  it('wait while the phone is hidden', async () => {
    await alert('put');
    await change({ stock: 2, isHidden: true });
    expect(await waiting()).toEqual([]);
    expect(await send()).toBe(0);
    await change({ isHidden: false });
    expect(await send()).toBe(1);
  });

  it('do not reach a customer who is blocked', async () => {
    await alert('put');
    await request(ctx.app).post(`${API}/admin/customers/${customer.id}/block`).set(admin.auth);
    await change({ stock: 2 });
    expect(await send()).toBe(0);
  });

  it('are refused for a phone in stock, an unknown phone and without an account', async () => {
    const inStock = await addProduct(ctx, admin, { stock: 1 });
    const res = await alert('put', inStock);
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('IN_STOCK');
    expect((await alert('put', 'nope')).status).toBe(404);
    expect((await request(ctx.app).get(`${API}/me/stock-alerts`)).status).toBe(401);
  });
});
