import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { beforeEach, expect, it } from 'vitest';
import { API, createTestApp, type TestContext } from '../../support/app.js';
import {
  addProduct,
  delivery,
  placeOrder,
  signIn,
  type TestSession,
} from '../../support/factories.js';

let ctx: TestContext;
let admin: TestSession;
let customer: TestSession;
let items: object[];

beforeEach(async () => {
  ctx = createTestApp();
  admin = await signIn(ctx, 'admin');
  customer = await signIn(ctx);
  items = [{ productId: await addProduct(ctx, admin), quantity: 1 }];
});

const act = (who: TestSession, path: string, body = {}) =>
  request(ctx.app).post(`${API}${path}`).set(who.auth).send(body);
const subjects = () => ctx.mails.map((mail) => mail.subject);

it('tells a customer that the order arrived and is on its way', async () => {
  const { id, code } = (await placeOrder(ctx, { items }, customer)).body;
  expect(ctx.mails).toHaveLength(1);
  expect(ctx.mails[0]).toMatchObject({ to: customer.email });
  expect(ctx.mails[0]?.text).toContain(code);
  expect(ctx.mails[0]?.text).not.toContain(delivery.phone);

  for (const from of ['pending', 'confirmed', 'shipping']) {
    expect((await act(admin, `/admin/orders/${id}/advance`, { from })).status).toBe(200);
  }
  await act(customer, `/orders/${id}/confirm-received`);
  expect(subjects()).toEqual([`Đã nhận đơn hàng ${code}`, `Đơn hàng ${code} đang được giao`]);
});

it('gives the reason when the shop cancels, and stays silent when the customer does', async () => {
  const first = (await placeOrder(ctx, { items }, customer)).body;
  const second = (await placeOrder(ctx, { items }, customer)).body;
  ctx.mails.length = 0;
  await act(customer, `/orders/${first.id}/cancel`, { reason: 'I changed my mind' });
  expect(ctx.mails).toEqual([]);
  await act(admin, `/admin/orders/${second.id}/cancel`, { reason: 'Out of this colour' });
  expect(subjects()).toEqual([`Đơn hàng ${second.code} đã bị hủy`]);
  expect(ctx.mails[0]?.text).toContain('Out of this colour');
});

it('mails once for a repeated request, and never to a guest', async () => {
  const again = () =>
    request(ctx.app)
      .post(`${API}/orders`)
      .set({ ...customer.auth, 'Idempotency-Key': key })
      .send({ ...delivery, items });
  const key = randomUUID();
  expect((await again()).body.id).toBe((await again()).body.id);
  expect(ctx.mails).toHaveLength(1);

  expect((await placeOrder(ctx, { items })).status).toBe(201);
  expect(ctx.mails).toHaveLength(1);
});
