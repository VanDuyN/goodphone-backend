import request from 'supertest';
import { beforeAll, describe, expect, it } from 'vitest';
import { API, createTestApp, type TestContext } from '../../support/app.js';
import { addProduct, placeOrder, signIn, type TestSession } from '../../support/factories.js';

let ctx: TestContext;
let admin: TestSession;

// 00:30 on 2 March in Vietnam, still 1 March in UTC.
const now = new Date('2026-03-01T17:30:00.000Z');

beforeAll(async () => {
  ctx = createTestApp();
  admin = await signIn(ctx, 'admin');
  const productId = await addProduct(ctx, admin, { name: 'Plenty', price: 1_000_000, stock: 50 });
  for (const stock of [5, 0, 6]) await addProduct(ctx, admin, { name: `Stock ${stock}`, stock });

  const plan = [
    [1, 'completed', '2026-03-01T17:10:00.000Z'], // today
    [2, 'completed', '2026-03-01T16:59:00.000Z'], // yesterday, this month
    [3, 'completed', '2026-02-28T16:59:00.000Z'], // last month, in the chart
    [4, 'completed', '2026-02-20T10:00:00.000Z'], // before the chart
    [1, 'pending', null],
  ] as const;
  for (const [quantity, status, completedAt] of plan) {
    const { id } = (await placeOrder(ctx, { items: [{ productId, quantity }] })).body;
    ctx.db
      .prepare('UPDATE orders SET status = ?, completed_at = ? WHERE id = ?')
      .run(status, completedAt, id);
  }
});

describe('admin statistics', () => {
  it('follow the Vietnamese calendar', () => {
    const stats = ctx.services.stats.overview(now);
    expect(stats.revenueToday).toBe(1_030_000);
    expect(stats.revenueMonth).toBe(3_060_000);
    expect(stats.salesByDay).toHaveLength(7);
    expect(stats.salesByDay[0]).toEqual({ day: '2026-02-24', orders: 0, revenue: 0 });
    expect(stats.salesByDay.slice(-3)).toEqual([
      { day: '2026-02-28', orders: 1, revenue: 3_030_000 },
      { day: '2026-03-01', orders: 1, revenue: 2_030_000 },
      { day: '2026-03-02', orders: 1, revenue: 1_030_000 },
    ]);
  });

  it('count every status and list what is running out', async () => {
    const { status, body } = await request(ctx.app).get(`${API}/admin/stats`).set(admin.auth);
    expect(status).toBe(200);
    expect(body.ordersByStatus).toEqual({
      pending: 1,
      confirmed: 0,
      shipping: 0,
      delivered: 0,
      completed: 4,
      cancelled: 0,
    });
    expect(body.lowStock.map((item: { name: string }) => item.name)).toEqual([
      'Stock 0',
      'Stock 5',
    ]);
    expect(body.lowStockTotal).toBe(2);
  });

  it('report the sales of a span of days', async () => {
    const report = (query: string) =>
      request(ctx.app).get(`${API}/admin/stats/sales?${query}`).set(admin.auth);
    const { status, body } = await report('from=2026-02-28&to=2026-03-01');
    expect(status).toBe(200);
    expect(body).toMatchObject({
      orders: 2,
      revenue: 5_060_000,
      days: [
        { day: '2026-02-28', orders: 1, revenue: 3_030_000 },
        { day: '2026-03-01', orders: 1, revenue: 2_030_000 },
      ],
      topProducts: [{ name: 'Plenty', quantity: 5, amount: 5_000_000 }],
    });
    const empty = await report('from=2025-01-01&to=2026-01-01');
    expect(empty.body.days).toHaveLength(366);
    expect(empty.body).toMatchObject({ orders: 0, revenue: 0, topProducts: [] });

    for (const query of [
      '',
      'from=2026-03-01',
      'from=yesterday&to=2026-03-01',
      'from=9999-12-31&to=9999-12-31',
      'from=2026-03-02&to=2026-03-01',
      'from=2025-01-01&to=2026-01-02',
    ]) {
      expect((await report(query)).status).toBe(400);
    }
  });

  it('are for admins only', async () => {
    const customer = await signIn(ctx);
    expect((await request(ctx.app).get(`${API}/admin/stats`)).status).toBe(401);
    const refused = await request(ctx.app).get(`${API}/admin/stats`).set(customer.auth);
    expect(refused.status).toBe(403);
  });
});
