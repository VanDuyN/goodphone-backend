import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { API, createTestApp, type TestContext } from '../../support/app.js';
import { addProduct, placeOrder, signIn, type TestSession } from '../../support/factories.js';

const SHIPPING = 30_000;

let ctx: TestContext;
let admin: TestSession;
let customer: TestSession;

beforeEach(async () => {
  ctx = createTestApp();
  admin = await signIn(ctx, 'admin');
  customer = await signIn(ctx);
});

const buy = (productId: string, quantity: number, session?: TestSession, extra: object = {}) =>
  placeOrder(ctx, { items: [{ productId, quantity }], ...extra }, session);
const stockOf = async (id: string) =>
  (await request(ctx.app).get(`${API}/products/${id}`)).body.stock as number;
const orderCount = () =>
  ctx.db.prepare<[], { n: number }>('SELECT COUNT(*) AS n FROM orders').get()?.n;
const addToCart = (productId: string, quantity: number) =>
  request(ctx.app).post(`${API}/cart/items`).set(customer.auth).send({ productId, quantity });
const cartIds = async () => {
  const res = await request(ctx.app).get(`${API}/cart`).set(customer.auth);
  return res.body.items.map((item: { product: { id: string } }) => item.product.id);
};

describe('buy now', () => {
  it('computes the total on the server and takes the stock', async () => {
    const id = await addProduct(ctx, admin, { price: 7_000_000, stock: 5 });
    const res = await buy(id, 2, customer, { total: 1, subtotal: 1, note: ' Call first ' });
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({
      isGuest: false,
      status: 'pending',
      subtotal: 14_000_000,
      shippingFee: SHIPPING,
      total: 14_000_000 + SHIPPING,
      itemCount: 2,
      note: 'Call first',
      payment: { method: 'cod', status: 'unpaid', reference: null },
      allowedActions: ['cancel', 'change_delivery'],
      shippingAddress: { city: 'TP. Hồ Chí Minh' },
      items: [{ productId: id, unitPrice: 7_000_000, quantity: 2, lineTotal: 14_000_000 }],
    });
    expect(res.body.code).toMatch(/^GP-[2-9A-Z]{8}$/);
    expect(await stockOf(id)).toBe(3);
  });

  it('refuses more than the stock and changes nothing', async () => {
    const plenty = await addProduct(ctx, admin, { stock: 9 });
    const scarce = await addProduct(ctx, admin, { stock: 1 });
    const items = [
      { productId: plenty, quantity: 2 },
      { productId: scarce, quantity: 2 },
    ];
    const res = await placeOrder(ctx, { items }, customer);
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('INSUFFICIENT_STOCK');
    expect(res.body.error.details).toEqual([expect.objectContaining({ field: scarce })]);
    expect(await stockOf(plenty)).toBe(9);
    expect(orderCount()).toBe(0);
  });

  it('never oversells when customers order at the same moment', async () => {
    const id = await addProduct(ctx, admin, { stock: 3 });
    const results = await Promise.all(Array.from({ length: 8 }, () => buy(id, 1)));
    expect(results.filter((res) => res.status === 201)).toHaveLength(3);
    expect(results.filter((res) => res.status === 409)).toHaveLength(5);
    expect(await stockOf(id)).toBe(0);
  });

  it('allows 10 of a product signed in and 5 as a guest', async () => {
    const id = await addProduct(ctx, admin, { stock: 100 });
    expect((await buy(id, 11, customer)).body.error.code).toBe('QUANTITY_LIMIT');
    expect((await buy(id, 10, customer)).status).toBe(201);
    expect((await buy(id, 6)).body.error.code).toBe('QUANTITY_LIMIT');
    expect((await buy(id, 5)).status).toBe(201);
  });

  it('stops when the total is not the one the customer saw', async () => {
    const id = await addProduct(ctx, admin, { price: 1_000_000 });
    const quote = await request(ctx.app)
      .post(`${API}/orders/quote`)
      .send({ items: [{ productId: id, quantity: 1 }] });
    expect(quote.body).toMatchObject({ subtotal: 1_000_000, total: 1_030_000 });
    const expectedTotal = quote.body.total as number;

    await request(ctx.app)
      .patch(`${API}/admin/products/${id}`)
      .set(admin.auth)
      .send({ price: 1_200_000 });
    const res = await buy(id, 1, customer, { expectedTotal });
    expect(res.body.error.code).toBe('TOTAL_CHANGED');
    expect(orderCount()).toBe(0);
    expect((await buy(id, 1, customer, { expectedTotal: 1_230_000 })).status).toBe(201);
  });

  it('keeps the price, name and image of the day of the order', async () => {
    const id = await addProduct(ctx, admin, { name: 'Old name', price: 1_000_000 });
    const order = (await buy(id, 1, customer)).body;
    const url = `${API}/admin/products/${id}`;
    await request(ctx.app).patch(url).set(admin.auth).send({ name: 'New name', price: 2 });
    await request(ctx.app).delete(url).set(admin.auth);
    const res = await request(ctx.app).get(`${API}/orders/${order.id}`).set(customer.auth);
    expect(res.body).toEqual(order);
    expect((await buy(id, 1, customer)).body.error.code).toBe('PRODUCT_UNAVAILABLE');
  });

  it('refuses an invalid form', async () => {
    const id = await addProduct(ctx, admin);
    const line = { productId: id, quantity: 1 };
    const bodies = [
      {},
      { items: [] },
      { items: [line, line] },
      { items: [line], cartProductIds: [id] },
      { items: [{ ...line, quantity: 0 }] },
      { items: [line], phone: '123' },
      { items: [line], recipientName: ' ' },
      { items: [line], shippingAddress: { street: 'x' } },
      { items: [line], paymentMethod: 'visa' },
    ];
    for (const body of bodies) {
      expect((await placeOrder(ctx, body, customer)).status, JSON.stringify(body)).toBe(400);
    }
    expect(orderCount()).toBe(0);
  });
});

describe('checkout from the cart', () => {
  it('buys the ticked lines and leaves the others', async () => {
    const a = await addProduct(ctx, admin, { price: 1_000_000 });
    const b = await addProduct(ctx, admin, { price: 2_000_000 });
    await addToCart(a, 3);
    await addToCart(b, 1);
    const res = await placeOrder(ctx, { cartProductIds: [a] }, customer);
    expect(res.body.total).toBe(3_000_000 + SHIPPING);
    expect(await cartIds()).toEqual([b]);

    const again = await placeOrder(ctx, { cartProductIds: [a] }, customer);
    expect(again.body.error.code).toBe('CART_ITEM_MISSING');
  });

  it('keeps the cart when the order fails', async () => {
    const id = await addProduct(ctx, admin, { stock: 4 });
    await addToCart(id, 4);
    await buy(id, 1);
    const res = await placeOrder(ctx, { cartProductIds: [id] }, customer);
    expect(res.body.error.code).toBe('INSUFFICIENT_STOCK');
    expect(await cartIds()).toEqual([id]);
  });

  it('needs an account', async () => {
    expect((await placeOrder(ctx, { cartProductIds: ['x'] })).status).toBe(401);
  });

  it('saves the address once when asked', async () => {
    const id = await addProduct(ctx, admin);
    await buy(id, 1, customer, { saveAddress: true });
    await buy(id, 1, customer, { saveAddress: true });
    const res = await request(ctx.app).get(`${API}/addresses`).set(customer.auth);
    expect(res.body.items).toHaveLength(1);
    expect(res.body.items[0]).toMatchObject({ street: '12 Example Street', isDefault: true });
  });
});

describe('guests', () => {
  it('order without an account and find the order by code and phone', async () => {
    const id = await addProduct(ctx, admin);
    const order = (await buy(id, 1)).body;
    expect(order).toMatchObject({ isGuest: true, allowedActions: ['cancel_by_lookup'] });

    const lookup = (code: string, phone: string) =>
      request(ctx.app).post(`${API}/orders/lookup`).send({ code, phone });
    const found = await lookup(order.code.toLowerCase(), '+84912345678');
    expect(found.status).toBe(200);
    expect(found.body).toEqual(order);
    expect((await lookup(order.code, '0987654321')).status).toBe(404);
    expect((await request(ctx.app).get(`${API}/orders/${order.id}`)).status).toBe(401);
  });

  it('cancel with the code, the phone and a reason', async () => {
    const id = await addProduct(ctx, admin, { stock: 3 });
    const { code } = (await buy(id, 2)).body;
    const cancel = (body: object) =>
      request(ctx.app)
        .post(`${API}/orders/lookup/cancel`)
        .send({ code, phone: '0912345678', reason: 'Ordered by mistake', ...body });

    expect((await cancel({ phone: '0987654321' })).status).toBe(404);
    expect((await cancel({ reason: 'no' })).status).toBe(400);
    const cancelled = await cancel({});
    expect(cancelled.status).toBe(200);
    expect(cancelled.body).toMatchObject({
      status: 'cancelled',
      cancelledBy: 'customer',
      cancelReason: 'Ordered by mistake',
      allowedActions: [],
    });
    expect((await request(ctx.app).get(`${API}/products/${id}`)).body.stock).toBe(3);
    expect((await cancel({})).body.error.code).toBe('INVALID_STATUS_CHANGE');
  });

  it('cannot cancel the order of an account', async () => {
    const id = await addProduct(ctx, admin);
    const customer = await signIn(ctx);
    const order = (await placeOrder(ctx, { items: [{ productId: id, quantity: 1 }] }, customer))
      .body;
    const { code, phone } = order;
    const found = await request(ctx.app).post(`${API}/orders/lookup`).send({ code, phone });
    expect(found.body.allowedActions).toEqual([]);
    const res = await request(ctx.app)
      .post(`${API}/orders/lookup/cancel`)
      .send({ code, phone, reason: 'Not my own order' });
    expect(res.status).toBe(404);
  });

  it('are not created by a token that no longer works', async () => {
    const id = await addProduct(ctx, admin);
    const res = await placeOrder(
      ctx,
      { items: [{ productId: id, quantity: 1 }] },
      {
        ...customer,
        auth: { Authorization: 'Bearer stale' },
      },
    );
    expect(res.status).toBe(401);
    expect(orderCount()).toBe(0);
  });
});

describe('customer orders', () => {
  const act = (id: string, action: string, body: object = {}, who = customer) =>
    request(ctx.app).post(`${API}/orders/${id}/${action}`).set(who.auth).send(body);
  const reason = 'I ordered the wrong colour';

  it('lists own orders by tab, newest first', async () => {
    const id = await addProduct(ctx, admin);
    const first = (await buy(id, 1, customer)).body;
    const second = (await buy(id, 2, customer)).body;
    await buy(id, 1, admin);
    await buy(id, 1);
    await act(first.id, 'cancel', { reason });

    const list = async (query: string) => {
      const res = await request(ctx.app).get(`${API}/orders${query}`).set(customer.auth);
      return res.body.items.map((order: { id: string }) => order.id);
    };
    expect(await list('')).toEqual([second.id, first.id]);
    expect(await list('?group=active')).toEqual([second.id]);
    expect(await list('?group=cancelled')).toEqual([first.id]);
    expect(await list('?status=completed')).toEqual([]);
  });

  it('cancels with a reason and gets the stock and the mock payment back', async () => {
    const id = await addProduct(ctx, admin, { stock: 5 });
    const order = (await buy(id, 3, customer, { paymentMethod: 'mock_card' })).body;
    expect(order.payment.status).toBe('paid');
    expect(order.payment.reference).toMatch(/^MOCK-/);

    expect((await act(order.id, 'cancel', { reason: 'too short' })).status).toBe(400);
    expect((await act(order.id, 'cancel', { reason }, admin)).status).toBe(404);
    const res = await act(order.id, 'cancel', { reason });
    expect(res.body).toMatchObject({
      status: 'cancelled',
      cancelledBy: 'customer',
      cancelReason: reason,
      payment: { status: 'refunded' },
      allowedActions: [],
    });
    expect(await stockOf(id)).toBe(5);
    expect((await act(order.id, 'cancel', { reason })).body.error.code).toBe(
      'INVALID_STATUS_CHANGE',
    );
    expect(await stockOf(id)).toBe(5);
  });

  it('confirms only what was delivered', async () => {
    const id = await addProduct(ctx, admin);
    const order = (await buy(id, 1, customer)).body;
    expect((await act(order.id, 'confirm-received')).status).toBe(409);
    ctx.db
      .prepare("UPDATE orders SET status = 'delivered', delivered_at = created_at WHERE id = ?")
      .run(order.id);
    expect((await act(order.id, 'cancel', { reason })).status).toBe(409);
    const res = await act(order.id, 'confirm-received');
    expect(res.body).toMatchObject({ status: 'completed', payment: { status: 'paid' } });
    expect(res.body.completedAt).not.toBeNull();
  });
});
