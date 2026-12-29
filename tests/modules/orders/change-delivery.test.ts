import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { API, createTestApp, type TestContext } from '../../support/app.js';
import { addProduct, placeOrder, signIn, type TestSession } from '../../support/factories.js';

let ctx: TestContext;
let admin: TestSession;
let customer: TestSession;
let id: string;

beforeEach(async () => {
  ctx = createTestApp();
  admin = await signIn(ctx, 'admin');
  customer = await signIn(ctx);
  const productId = await addProduct(ctx, admin);
  id = (await placeOrder(ctx, { items: [{ productId, quantity: 1 }], note: 'Ring' }, customer)).body
    .id;
});

const change = (body: object, who = customer) =>
  request(ctx.app).patch(`${API}/orders/${id}/delivery`).set(who.auth).send(body);
const changeAsAdmin = (body: object) =>
  request(ctx.app).patch(`${API}/admin/orders/${id}/delivery`).set(admin.auth).send(body);
const advance = (from: string) =>
  request(ctx.app).post(`${API}/admin/orders/${id}/advance`).set(admin.auth).send({ from });

describe('the delivery details of an order', () => {
  it('change one by one and leave the rest alone', async () => {
    const before = (await request(ctx.app).get(`${API}/orders/${id}`).set(customer.auth)).body;
    const { status, body } = await change({ phone: '+84987654321', recipientName: 'Đặng Bình' });
    expect(status).toBe(200);
    expect(body).toEqual({ ...before, phone: '0987654321', recipientName: 'Đặng Bình' });

    const place = { street: '2 New Street', ward: 'W', district: 'D', city: 'Huế' };
    const moved = await change({ shippingAddress: place, note: '' });
    expect(moved.body).toMatchObject({ shippingAddress: place, note: '', phone: '0987654321' });

    const found = await request(ctx.app).get(`${API}/admin/orders?q=dang`).set(admin.auth);
    expect(found.body.items).toHaveLength(1);
  });

  it('are fixed for the customer once confirmed and for everybody once on the way', async () => {
    const actions = ['cancel', 'change_delivery', 'advance'];
    expect((await advance('pending')).body.allowedActions).toEqual(actions);
    const refused = await change({ note: 'Too late' });
    expect(refused.status).toBe(409);
    expect(refused.body.error.code).toBe('INVALID_STATUS_CHANGE');
    expect((await changeAsAdmin({ note: 'By phone' })).body.note).toBe('By phone');

    expect((await advance('confirmed')).body.allowedActions).toEqual(['cancel', 'advance']);
    expect((await changeAsAdmin({ note: 'Too late' })).status).toBe(409);
  });

  it('tell the shop who corrected them last', async () => {
    const seen = async () =>
      (await request(ctx.app).get(`${API}/admin/orders/${id}`).set(admin.auth)).body.deliveryChange;
    expect(await seen()).toBeNull();
    await change({ phone: '0987654321' });
    expect(await seen()).toEqual({ at: expect.any(String), by: 'customer' });
    expect((await changeAsAdmin({ note: 'By phone' })).body.deliveryChange.by).toBe('admin');
  });

  it('are changed by nobody else and only to something that makes sense', async () => {
    expect((await change({ note: 'Mine now' }, await signIn(ctx))).status).toBe(404);
    for (const body of [{}, { phone: '12' }, { recipientName: ' ' }, { shippingAddress: {} }]) {
      expect((await change(body)).status).toBe(400);
    }
  });
});
