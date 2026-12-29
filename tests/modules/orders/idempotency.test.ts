import { beforeEach, describe, expect, it } from 'vitest';
import { createTestApp, type TestContext } from '../../support/app.js';
import { addProduct, placeOrder, signIn, type TestSession } from '../../support/factories.js';

const KEY = '3f0c4f0e-5a0e-4d53-9f1b-0c5f7a3f1b11';

let ctx: TestContext;
let customer: TestSession;
let productId: string;

beforeEach(async () => {
  ctx = createTestApp();
  productId = await addProduct(ctx, await signIn(ctx, 'admin'), { stock: 5 });
  customer = await signIn(ctx);
});

const order = (quantity = 1, session?: TestSession, key = KEY, extra = {}) =>
  placeOrder(ctx, { items: [{ productId, quantity }], ...extra }, session).set(
    'Idempotency-Key',
    key,
  );
const stock = () =>
  ctx.db
    .prepare<[string], { stock: number }>('SELECT stock FROM products WHERE id = ?')
    .get(productId)?.stock;

describe('Idempotency-Key', () => {
  it.each(['customer', 'guest'])('places the order of a %s only once', async (who) => {
    const session = who === 'customer' ? customer : undefined;
    const answers = await Promise.all([order(2, session), order(2, session)]);
    const again = await order(2, session, KEY, { expectedTotal: 1 });
    for (const { status, body } of [...answers, again]) {
      expect(status).toBe(201);
      expect(body).toEqual(answers[0]?.body);
    }
    expect(stock()).toBe(3);
  });

  it('is refused for a different order, naming the one that was placed', async () => {
    const { code } = (await order(1)).body;
    const { status, body } = await order(2);
    expect(status).toBe(409);
    expect(body.error.code).toBe('IDEMPOTENCY_KEY_REUSED');
    expect(body.error.details).toEqual([{ field: 'code', message: code }]);
    expect(stock()).toBe(4);
  });

  it('is not used up by an order that failed', async () => {
    expect((await order(6)).status).toBe(409);
    expect((await order(5)).status).toBe(201);
  });

  it('belongs to one account', async () => {
    const other = await signIn(ctx);
    const ids = [];
    for (const session of [customer, other, undefined]) ids.push((await order(1, session)).body.id);
    expect(new Set(ids).size).toBe(3);
  });

  it('must be long enough to be unique', async () => {
    const { status, body } = await order(1, undefined, 'short');
    expect(status).toBe(400);
    expect(body.error.details[0].field).toBe('Idempotency-Key');
  });
});
