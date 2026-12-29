import request from 'supertest';
import { beforeAll, describe, expect, it } from 'vitest';
import { API, createTestApp, type TestContext } from '../../support/app.js';
import { addProduct, placeOrder, signIn, type TestSession } from '../../support/factories.js';

let ctx: TestContext;
let admin: TestSession;
let an: TestSession;
let binh: TestSession;
const orders: Record<string, string> = {};

const get = (path: string, who = admin) =>
  request(ctx.app)
    .get(API + path)
    .set(who.auth);
const ids = async (path: string) =>
  (await get(path)).body.items.map((item: { id: string }) => item.id);

beforeAll(async () => {
  ctx = createTestApp();
  admin = await signIn(ctx, 'admin');
  an = await signIn(ctx);
  binh = await signIn(ctx);
  const rename = ctx.db.prepare(
    'UPDATE users SET first_name = ?, last_name = ?, phone = ?, created_at = ? WHERE id = ?',
  );
  rename.run('Ân', 'Nguyễn', '0911111111', '2026-01-01T00:00:00.000Z', an.id);
  rename.run('Bình', 'Đỗ', '0922222222', '2026-02-01T00:00:00.000Z', binh.id);

  const productId = await addProduct(ctx, admin, { price: 1_000_000, stock: 50 });
  // The last moment of 9 March and the first of 10 March, in Vietnam.
  const plan = [
    ['anDone', an, 1, 'completed', '2026-03-09T16:59:59.999Z'],
    ['anOpen', an, 3, 'pending', '2026-03-09T17:00:00.000Z'],
    ['binhDone', binh, 2, 'completed', '2026-03-10T03:00:00.000Z'],
    ['guest', undefined, 1, 'pending', '2026-03-11T03:00:00.000Z'],
  ] as const;
  for (const [key, who, quantity, status, createdAt] of plan) {
    const { id } = (await placeOrder(ctx, { items: [{ productId, quantity }] }, who)).body;
    ctx.db
      .prepare('UPDATE orders SET status = ?, created_at = ? WHERE id = ?')
      .run(status, createdAt, id);
    orders[key] = id;
  }
});

describe('admin customers', () => {
  it('count orders and add up what was completed', async () => {
    const { body } = await get('/admin/customers');
    expect(body.pagination.total).toBe(2);
    expect(body.items.map((item: { id: string }) => item.id)).toEqual([binh.id, an.id]);
    expect((await get(`/admin/customers/${an.id}`)).body).toEqual({
      id: an.id,
      email: an.email,
      firstName: 'Ân',
      lastName: 'Nguyễn',
      phone: '0911111111',
      createdAt: '2026-01-01T00:00:00.000Z',
      orderCount: 2,
      totalSpent: 1_030_000,
      isBlocked: false,
    });
    expect(await ids('/admin/customers?sort=top_spending&limit=1')).toEqual([binh.id]);
  });

  it.each([
    ['nguyen an', 'an'],
    ['Ân Nguyễn', 'an'],
    ['do binh', 'binh'],
    ['0922', 'binh'],
  ])('are found by %s', async (q, who) => {
    const expected = who === 'an' ? an.id : binh.id;
    expect(await ids(`/admin/customers?q=${encodeURIComponent(q)}`)).toEqual([expected]);
  });

  it('are found by email, and % is not a wildcard', async () => {
    expect(await ids(`/admin/customers?q=${an.email.toUpperCase()}`)).toEqual([an.id]);
    expect(await ids('/admin/customers?q=%25')).toEqual([]);
  });

  it('are closed to customers, and admins are not among them', async () => {
    for (const path of ['', `/${an.id}`]) {
      expect((await request(ctx.app).get(`${API}/admin/customers${path}`)).status).toBe(401);
      expect((await get(`/admin/customers${path}`, an)).status).toBe(403);
    }
    expect((await get(`/admin/customers/${admin.id}`)).status).toBe(404);
  });
});

describe('admin order filters', () => {
  it.each([
    ['customer=guest', ['guest']],
    ['customer=registered', ['binhDone', 'anOpen', 'anDone']],
    ['customer=registered&status=completed&sort=oldest', ['anDone', 'binhDone']],
    ['from=2026-03-10&to=2026-03-10', ['binhDone', 'anOpen']],
    ['to=2026-03-09', ['anDone']],
    ['from=2026-03-11', ['guest']],
    ['sort=highest_total&limit=2', ['anOpen', 'binhDone']],
  ])('%s', async (query, expected) => {
    expect(await ids(`/admin/orders?${query}`)).toEqual(expected.map((key) => orders[key]));
  });

  it('one customer by id', async () => {
    expect(await ids(`/admin/orders?customer=${an.id}`)).toEqual([orders.anOpen, orders.anDone]);
  });

  it.each(['from=10-03-2026', 'to=2026-02-30', 'sort=random'])('refuses %s', async (query) => {
    expect((await get(`/admin/orders?${query}`)).status).toBe(400);
  });
});
