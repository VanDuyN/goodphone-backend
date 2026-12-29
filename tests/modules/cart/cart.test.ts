import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { API, createTestApp, type TestContext } from '../../support/app.js';
import { addProduct, signIn, type TestSession } from '../../support/factories.js';

let ctx: TestContext;
let admin: TestSession;
let customer: TestSession;

beforeEach(async () => {
  ctx = createTestApp();
  admin = await signIn(ctx, 'admin');
  customer = await signIn(ctx);
});

const getCart = (who = customer) => request(ctx.app).get(`${API}/cart`).set(who.auth);
const add = (productId: string, quantity: number) =>
  request(ctx.app).post(`${API}/cart/items`).set(customer.auth).send({ productId, quantity });
const set = (productId: string, quantity: number) =>
  request(ctx.app).put(`${API}/cart/items/${productId}`).set(customer.auth).send({ quantity });

describe('cart', () => {
  it('needs an account and belongs to it', async () => {
    expect((await request(ctx.app).get(`${API}/cart`)).status).toBe(401);
    const id = await addProduct(ctx, admin);
    await add(id, 1);
    expect((await getCart(admin)).body.items).toEqual([]);
  });

  it('adds up quantities and totals', async () => {
    const a = await addProduct(ctx, admin, { price: 1_000_000 });
    const b = await addProduct(ctx, admin, { price: 2_500_000 });
    await add(a, 1);
    await add(b, 2);
    const res = await add(a, 2);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ totalQuantity: 5, subtotal: 8_000_000 });
    expect(res.body.items[0]).toMatchObject({ quantity: 3, lineTotal: 3_000_000 });
    expect((await getCart()).body).toEqual(res.body);
  });

  it('keeps to the limit of 10 and to the stock', async () => {
    const plenty = await addProduct(ctx, admin, { stock: 50 });
    const scarce = await addProduct(ctx, admin, { stock: 2 });
    await add(plenty, 8);
    expect((await add(plenty, 3)).body.error.code).toBe('QUANTITY_LIMIT');
    expect((await add(plenty, 2)).status).toBe(200);
    const res = await add(scarce, 3);
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('INSUFFICIENT_STOCK');
    expect((await getCart()).body.totalQuantity).toBe(10);
  });

  it('sets, removes and clears', async () => {
    const a = await addProduct(ctx, admin);
    const b = await addProduct(ctx, admin);
    await add(a, 5);
    await add(b, 1);
    expect((await set(a, 2)).body.totalQuantity).toBe(3);
    expect((await set(a, 0)).status).toBe(400);
    expect((await set('missing', 1)).status).toBe(404);

    const remove = () => request(ctx.app).delete(`${API}/cart/items/${a}`).set(customer.auth);
    expect((await remove()).body.totalQuantity).toBe(1);
    expect((await remove()).status).toBe(404);
    expect((await set(a, 1)).status).toBe(404);
    const cleared = await request(ctx.app).delete(`${API}/cart`).set(customer.auth);
    expect(cleared.body).toEqual({ items: [], totalQuantity: 0, subtotal: 0 });
  });

  it('follows changes made by an admin', async () => {
    const a = await addProduct(ctx, admin);
    const b = await addProduct(ctx, admin);
    await add(a, 3);
    await add(b, 1);
    const url = `${API}/admin/products`;
    await request(ctx.app).patch(`${url}/${a}`).set(admin.auth).send({ stock: 2, price: 10 });
    await request(ctx.app).delete(`${url}/${b}`).set(admin.auth);
    const { items, subtotal } = (await getCart()).body;
    expect(items).toHaveLength(1);
    expect(items[0].available).toBe(false);
    expect(subtotal).toBe(30);
    expect((await add(b, 1)).status).toBe(404);
  });
});
