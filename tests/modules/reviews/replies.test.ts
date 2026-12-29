import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { API, createTestApp, type TestContext } from '../../support/app.js';
import { addProduct, placeOrder, signIn, type TestSession } from '../../support/factories.js';

let ctx: TestContext;
let admin: TestSession;
let productId: string;
let customer: TestSession;
let reviewId: string;

const write = (rating: number, comment = '') =>
  request(ctx.app)
    .put(`${API}/products/${productId}/reviews/me`)
    .set(customer.auth)
    .send({ rating, comment });
const all = (query = '') => request(ctx.app).get(`${API}/admin/reviews${query}`).set(admin.auth);
const reply = (text: unknown, id = reviewId) =>
  request(ctx.app).put(`${API}/admin/reviews/${id}/reply`).set(admin.auth).send({ text });
const takeBack = (id = reviewId) =>
  request(ctx.app).delete(`${API}/admin/reviews/${id}/reply`).set(admin.auth);
const published = async () =>
  (await request(ctx.app).get(`${API}/products/${productId}/reviews`)).body.items[0];

beforeEach(async () => {
  ctx = createTestApp();
  admin = await signIn(ctx, 'admin');
  productId = await addProduct(ctx, admin, { name: 'Phone A' });
  customer = await signIn(ctx);
  const order = await placeOrder(ctx, { items: [{ productId, quantity: 1 }] }, customer);
  ctx.db.prepare("UPDATE orders SET status = 'completed' WHERE id = ?").run(order.body.id);
  reviewId = (await write(2, 'Slow')).body.id;
});

describe('replies to reviews', () => {
  it('are shown below the review, can be changed and taken back', async () => {
    expect((await published()).reply).toBeNull();

    const res = await reply('  Sorry to hear that ');
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      id: reviewId,
      product: { id: productId, name: 'Phone A' },
      reply: { text: 'Sorry to hear that' },
    });
    expect((await published()).reply.text).toBe('Sorry to hear that');

    await reply('Please call us');
    expect((await published()).reply.text).toBe('Please call us');

    expect((await takeBack()).status).toBe(204);
    expect((await takeBack()).status).toBe(204);
    expect((await published()).reply).toBeNull();
  });

  it('decide which reviews are waiting, and a changed review waits again', async () => {
    const ids = async (query: string) =>
      (await all(query)).body.items.map((review: { id: string }) => review.id);
    expect(await ids('?answered=false')).toEqual([reviewId]);
    expect(await ids('?answered=true')).toEqual([]);

    await reply('Sorry');
    expect(await ids('?answered=false')).toEqual([]);
    expect(await ids('?answered=true')).toEqual([reviewId]);

    ctx.db.prepare("UPDATE reviews SET replied_at = '2020-01-01T00:00:00.000Z'").run();
    await write(1, 'Still slow');
    expect(await ids('?answered=false')).toEqual([reviewId]);
    expect((await published()).reply.text).toBe('Sorry');
  });

  it('can be looked up for one product, also while it is hidden', async () => {
    const other = await addProduct(ctx, admin, { name: 'Phone B' });
    ctx.db.prepare('UPDATE products SET is_hidden = 1 WHERE id = ?').run(productId);
    expect((await all(`?product=${productId}`)).body).toMatchObject({
      pagination: { total: 1 },
      items: [{ id: reviewId, product: { id: productId } }],
    });
    expect((await all(`?product=${productId}&rating=5`)).body.items).toEqual([]);
    expect((await all(`?product=${other}`)).body).toMatchObject({
      pagination: { total: 0 },
      items: [],
    });
  });

  it('are refused without text, for unknown reviews and for customers', async () => {
    for (const text of ['  ', 'x'.repeat(501), undefined]) {
      expect((await reply(text)).status).toBe(400);
    }
    expect((await reply('Hello', 'nope')).status).toBe(404);
    expect((await takeBack('nope')).status).toBe(404);
    const url = `${API}/admin/reviews`;
    expect((await request(ctx.app).get(url).set(customer.auth)).status).toBe(403);
    expect((await request(ctx.app).get(url)).status).toBe(401);
  });
});

describe('the list of all reviews', () => {
  it('filters by rating, counts, and leaves out deleted products but not hidden ones', async () => {
    expect((await all('?rating=2')).body.pagination.total).toBe(1);
    expect((await all('?rating=5')).body.pagination.total).toBe(0);
    expect((await all('?answered=perhaps')).status).toBe(400);

    const product = `${API}/admin/products/${productId}`;
    await request(ctx.app).patch(product).set(admin.auth).send({ isHidden: true });
    expect((await all()).body.pagination.total).toBe(1);
    await request(ctx.app).delete(product).set(admin.auth);
    expect((await all()).body).toMatchObject({ items: [], pagination: { total: 0 } });
  });
});
