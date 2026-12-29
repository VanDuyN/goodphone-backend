import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { addDays, dayOf } from '../../../src/lib/vietnam-time.js';
import { API, createTestApp, type TestContext } from '../../support/app.js';
import {
  addProduct,
  delivery,
  placeOrder,
  signIn,
  type TestSession,
} from '../../support/factories.js';

const today = dayOf(new Date());

let ctx: TestContext;
let admin: TestSession;
let customer: TestSession;
let productId: string;

beforeEach(async () => {
  ctx = createTestApp();
  admin = await signIn(ctx, 'admin');
  customer = await signIn(ctx);
  productId = await addProduct(ctx, admin, { price: 1_000_000, stock: 10 });
});

const addCode = (body: object) =>
  request(ctx.app)
    .post(`${API}/admin/discounts`)
    .set(admin.auth)
    .send({ code: 'TET2027', kind: 'percent', value: 10, ...body });
const change = (code: string, body: object) =>
  request(ctx.app).patch(`${API}/admin/discounts/${code}`).set(admin.auth).send(body);
const timesUsed = async () =>
  (await request(ctx.app).get(`${API}/admin/discounts`).set(admin.auth)).body.items[0]
    .timesUsed as number;
const quote = (discountCode: string, quantity = 1) =>
  request(ctx.app)
    .post(`${API}/orders/quote`)
    .send({ items: [{ productId, quantity }], discountCode });
const buy = (extra: object = {}) =>
  placeOrder(
    ctx,
    { items: [{ productId, quantity: 1 }], discountCode: 'TET2027', ...extra },
    customer,
  );
const errorOf = (res: { status: number; body: { error?: { code: string } } }) => [
  res.status,
  res.body.error?.code,
];

describe('discount codes', () => {
  it('are managed by admins only', async () => {
    const url = `${API}/admin/discounts`;
    expect((await request(ctx.app).get(url)).status).toBe(401);
    expect((await request(ctx.app).post(url).set(customer.auth).send({})).status).toBe(403);
    expect((await addCode({ code: ' tet2027 ' })).body).toMatchObject({
      code: 'TET2027',
      minSubtotal: 0,
      maxUses: null,
      isActive: true,
      timesUsed: 0,
    });
    expect(errorOf(await addCode({}))).toEqual([409, 'DISCOUNT_EXISTS']);
    expect((await change('tet2027', { isActive: false })).body.isActive).toBe(false);
    const list = (query: string) =>
      request(ctx.app)
        .get(url + query)
        .set(admin.auth);
    expect((await list('?isActive=true')).body.items).toEqual([]);
    expect((await list('?isActive=false')).body.pagination.total).toBe(1);
    expect((await change('NOPE', { isActive: false })).status).toBe(404);
  });

  it.each([
    ['a percentage above 100', { value: 101 }],
    ['a highest amount on a fixed amount', { kind: 'amount', value: 50_000, maxAmount: 10_000 }],
    ['an end before the start', { startsOn: '2027-02-02', endsOn: '2027-02-01' }],
    ['a name with spaces', { code: 'TET 2027' }],
  ])('refuse %s', async (_name, body) => {
    expect(errorOf(await addCode(body))).toEqual([400, 'VALIDATION_ERROR']);
  });

  it('refuse a change that contradicts what is saved', async () => {
    await addCode({ startsOn: '2027-02-02' });
    expect((await change('TET2027', { endsOn: '2027-02-01' })).status).toBe(400);
    expect((await change('TET2027', { startsOn: null, endsOn: '2027-02-01' })).status).toBe(200);
    expect((await change('TET2027', { value: 50 })).status).toBe(400);
  });

  it('take a percentage off the goods, up to a highest amount', async () => {
    await addCode({ value: 15, maxAmount: 200_000 });
    expect((await quote('tet2027')).body).toMatchObject({
      subtotal: 1_000_000,
      discountCode: 'TET2027',
      discount: 150_000,
      shippingFee: 30_000,
      total: 880_000,
    });
    expect((await quote('TET2027', 2)).body.discount).toBe(200_000);
  });

  it('never take off more than the goods cost', async () => {
    await addCode({ kind: 'amount', value: 5_000_000 });
    expect((await quote('TET2027')).body).toMatchObject({ discount: 1_000_000, total: 30_000 });
  });

  it('work only within their limits', async () => {
    expect(errorOf(await quote('UNKNOWN'))).toEqual([409, 'DISCOUNT_NOT_VALID']);
    await addCode({ minSubtotal: 1_500_000 });
    expect(errorOf(await quote('TET2027'))).toEqual([409, 'DISCOUNT_BELOW_MINIMUM']);
    expect((await quote('TET2027', 2)).status).toBe(200);

    await change('TET2027', { minSubtotal: 0, startsOn: addDays(today, 1) });
    expect(errorOf(await quote('TET2027'))).toEqual([409, 'DISCOUNT_NOT_VALID']);
    await change('TET2027', { startsOn: null, endsOn: addDays(today, -1) });
    expect(errorOf(await quote('TET2027'))).toEqual([409, 'DISCOUNT_NOT_VALID']);
    await change('TET2027', { startsOn: today, endsOn: today });
    expect((await quote('TET2027')).status).toBe(200);
    await change('TET2027', { isActive: false });
    expect(errorOf(await quote('TET2027'))).toEqual([409, 'DISCOUNT_NOT_VALID']);
  });

  it('are written on the order, counted, and free again after a cancel', async () => {
    await addCode({ kind: 'amount', value: 100_000, maxUses: 1 });
    const placed = await buy({ expectedTotal: 930_000 });
    expect(placed.status).toBe(201);
    expect(placed.body).toMatchObject({
      discountCode: 'TET2027',
      discount: 100_000,
      total: 930_000,
    });
    expect(await timesUsed()).toBe(1);

    expect(errorOf(await buy())).toEqual([409, 'DISCOUNT_NOT_VALID']);
    await request(ctx.app)
      .post(`${API}/orders/${placed.body.id}/cancel`)
      .set(customer.auth)
      .send({ reason: 'I found another phone' });
    expect(await timesUsed()).toBe(0);
    expect((await buy()).status).toBe(201);
  });

  it('can be for one order per customer', async () => {
    expect((await addCode({ oncePerCustomer: true })).body.oncePerCustomer).toBe(true);
    const quoteAs = (session: TestSession) => quote('TET2027').set(session.auth);

    expect(errorOf(await quote('TET2027'))).toEqual([409, 'DISCOUNT_NOT_VALID']);
    expect((await quoteAs(customer)).status).toBe(200);
    const placed = await buy();
    expect(placed.status).toBe(201);
    expect(errorOf(await quoteAs(customer))).toEqual([409, 'DISCOUNT_NOT_VALID']);
    expect(errorOf(await buy())).toEqual([409, 'DISCOUNT_NOT_VALID']);
    expect((await quoteAs(await signIn(ctx))).status).toBe(200);

    await request(ctx.app)
      .post(`${API}/orders/${placed.body.id}/cancel`)
      .set(customer.auth)
      .send({ reason: 'I found another phone' });
    expect((await quoteAs(customer)).status).toBe(200);

    expect((await buy()).status).toBe(201);
    expect((await change('TET2027', { oncePerCustomer: false })).body.oncePerCustomer).toBe(false);
    expect((await buy()).status).toBe(201);
  });

  it('are not used up by an order that fails or is sent twice', async () => {
    await addCode({});
    expect((await buy({ expectedTotal: 1 })).status).toBe(409);
    expect(await timesUsed()).toBe(0);
    const send = () =>
      request(ctx.app)
        .post(`${API}/orders`)
        .set(customer.auth)
        .set('Idempotency-Key', 'one-checkout')
        .send({ ...delivery, items: [{ productId, quantity: 1 }], discountCode: 'TET2027' });
    const first = await send();
    expect((await send()).body.id).toBe(first.body.id);
    expect(await timesUsed()).toBe(1);
  });
});
