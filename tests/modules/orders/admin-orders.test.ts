import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { API, createTestApp, type TestContext } from '../../support/app.js';
import { addProduct, placeOrder, signIn, type TestSession } from '../../support/factories.js';

const reason = 'The customer asked us to stop';

let ctx: TestContext;
let admin: TestSession;
let customer: TestSession;
let productId: string;

beforeEach(async () => {
  ctx = createTestApp();
  admin = await signIn(ctx, 'admin');
  customer = await signIn(ctx);
  productId = await addProduct(ctx, admin, { stock: 10 });
});

const order = async (session?: TestSession, extra: object = {}) =>
  (await placeOrder(ctx, { items: [{ productId, quantity: 2 }], ...extra }, session)).body as {
    id: string;
    code: string;
  };
const post = (id: string, action: string, body: object, who = admin) =>
  request(ctx.app).post(`${API}/admin/orders/${id}/${action}`).set(who.auth).send(body);
const advance = (id: string, from: string) => post(id, 'advance', { from });
const figures = async () => {
  const { stock, sold } = (await request(ctx.app).get(`${API}/products/${productId}`)).body;
  return { stock, sold };
};
const list = (query = '') => request(ctx.app).get(`${API}/admin/orders${query}`).set(admin.auth);
const ids = async (query: string) =>
  (await list(query)).body.items.map((item: { id: string }) => item.id);

describe('admin orders', () => {
  it('are closed to visitors and customers', async () => {
    const { id } = await order(customer);
    const paths = [
      ['get', ''],
      ['get', '/export'],
      ['get', `/${id}`],
      ['post', `/${id}/advance`],
      ['post', `/${id}/cancel`],
    ] as const;
    for (const [method, path] of paths) {
      const url = `${API}/admin/orders${path}`;
      expect((await request(ctx.app)[method](url)).status).toBe(401);
      expect((await request(ctx.app)[method](url).set(customer.auth)).status).toBe(403);
    }
  });

  it('come as a file for a spreadsheet, with the filters of the list', async () => {
    const mine = await order(customer, { note: '=HYPERLINK("http://example.com")' });
    const other = await order();
    const file = await list('/export?customer=registered');
    expect(file.status).toBe(200);
    expect(file.headers['content-type']).toBe('text/csv; charset=utf-8');
    expect(file.headers['content-disposition']).toBe('attachment; filename=orders.csv');
    const lines = file.text.trimEnd().split('\r\n');
    expect(lines).toHaveLength(2);
    expect(lines[0]).toMatch(/^\uFEFF?Mã đơn,Ngày đặt/);
    expect(lines[1]).toContain(mine.code);
    expect(lines[1]).toContain('Chờ xác nhận');
    expect(lines[1]).toContain('2 x ');
    expect(lines[1]).toMatch(/,0\d{3} \d{3} \d{3,4},/);
    expect(lines[1]).toContain(`"'=HYPERLINK(""http://example.com"")"`);
    expect((await list('/export')).text).toContain(other.code);
    expect((await list('/export?from=soon')).status).toBe(400);
  });

  it('do not fit in one file when there are more than 5,000', async () => {
    const { id } = await order();
    const row = ctx.db.prepare('SELECT * FROM orders WHERE id = ?').get(id) as object;
    const names = Object.keys(row).filter((name) => name !== 'total');
    const insert = ctx.db.prepare(
      `INSERT INTO orders (${names.join()}) VALUES (${names.map((name) => `@${name}`).join()})`,
    );
    ctx.db.transaction(() => {
      for (let n = 1; n < 5000; n += 1) insert.run({ ...row, id: `copy-${n}`, code: `GP-${n}` });
    })();
    expect((await list('/export')).text.trimEnd().split('\r\n')).toHaveLength(5001);
    insert.run({ ...row, id: 'one-more', code: 'GP-ONE-MORE' });
    const refused = await list('/export');
    expect([refused.status, refused.body.error.code]).toEqual([409, 'EXPORT_TOO_LARGE']);
  });

  it('walk through every status until the customer confirms', async () => {
    const { id } = await order(customer);
    const steps = [
      ['pending', 'confirmed', 'confirmedAt'],
      ['confirmed', 'shipping', 'shippedAt'],
      ['shipping', 'delivered', 'deliveredAt'],
    ] as const;
    for (const [from, to, time] of steps) {
      expect(await figures()).toEqual({ stock: 8, sold: 0 });
      const res = await advance(id, from);
      expect(res.status).toBe(200);
      expect(res.body.status).toBe(to);
      expect(res.body[time]).not.toBeNull();
    }
    expect(await figures()).toEqual({ stock: 8, sold: 2 });

    const done = await request(ctx.app)
      .post(`${API}/orders/${id}/confirm-received`)
      .set(customer.auth);
    expect(done.body).toMatchObject({ status: 'completed', payment: { status: 'paid' } });
    expect(await figures()).toEqual({ stock: 8, sold: 2 });

    const final = await request(ctx.app).get(`${API}/admin/orders/${id}`).set(admin.auth);
    expect(final.body).toMatchObject({ nextStatus: null, allowedActions: [] });
    expect((await advance(id, 'completed')).status).toBe(409);
    expect((await post(id, 'cancel', { reason })).status).toBe(409);
  });

  it('finish guest orders without a delivered step', async () => {
    const { id } = await order();
    await advance(id, 'pending');
    const shipping = await advance(id, 'confirmed');
    expect(shipping.body).toMatchObject({ customer: null, nextStatus: 'completed' });
    expect((await advance(id, 'shipping')).body.status).toBe('completed');
    expect(await figures()).toEqual({ stock: 8, sold: 2 });
  });

  it('do not skip a step when the button is pressed twice', async () => {
    const { id } = await order(customer);
    expect((await advance(id, 'pending')).status).toBe(200);
    const second = await advance(id, 'pending');
    expect(second.status).toBe(409);
    expect(second.body.error.code).toBe('INVALID_STATUS_CHANGE');
    expect((await list()).body.items[0].status).toBe('confirmed');
  });

  it('undo stock and sales when a delivered order is cancelled', async () => {
    const { id } = await order(customer);
    for (const from of ['pending', 'confirmed', 'shipping']) await advance(id, from);
    expect((await post(id, 'cancel', { reason: 'short' })).status).toBe(400);
    const res = await post(id, 'cancel', { reason });
    expect(res.body).toMatchObject({ status: 'cancelled', cancelledBy: 'admin' });
    expect(await figures()).toEqual({ stock: 10, sold: 0 });
  });

  it('list everybody, with search and tabs', async () => {
    const mine = await order(customer);
    const guest = await order(undefined, { recipientName: 'Trần Đức', phone: '0987654321' });
    await post(guest.id, 'cancel', { reason });

    const all = (await list()).body;
    expect(all.pagination.total).toBe(2);
    expect(all.items[1]).toMatchObject({
      customer: { id: customer.id, email: customer.email },
      nextStatus: 'confirmed',
      allowedActions: ['cancel', 'change_delivery', 'advance'],
      itemCount: 2,
    });
    expect(await ids('?group=active')).toEqual([mine.id]);
    expect(await ids('?q=tran duc')).toEqual([guest.id]);
    expect(await ids('?q=98765')).toEqual([guest.id]);
    expect(await ids(`?q=${mine.code.toLowerCase()}`)).toEqual([mine.id]);
    expect(await ids('?q=%25')).toEqual([]);
    expect((await list('?status=nope')).status).toBe(400);
  });
});
