import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { API, createTestApp, type TestContext } from '../../support/app.js';
import { addProduct, placeOrder, signIn, type TestSession } from '../../support/factories.js';

let ctx: TestContext;
let admin: TestSession;
let productId: string;

beforeEach(async () => {
  ctx = createTestApp();
  admin = await signIn(ctx, 'admin');
  productId = await addProduct(ctx, admin);
});

const mine = (method: 'get' | 'put' | 'delete', who: TestSession, body?: object) =>
  request(ctx.app)[method](`${API}/products/${productId}/reviews/me`).set(who.auth).send(body);
const list = (query = '') => request(ctx.app).get(`${API}/products/${productId}/reviews${query}`);
const product = async () => (await request(ctx.app).get(`${API}/products/${productId}`)).body;

/** A customer who bought the product and has the order in the given status. */
async function buyer(status = 'completed') {
  const session = await signIn(ctx);
  const { id } = (await placeOrder(ctx, { items: [{ productId, quantity: 1 }] }, session)).body;
  ctx.db.prepare('UPDATE orders SET status = ? WHERE id = ?').run(status, id);
  return session;
}

describe('reviews', () => {
  it('need a finished order with the product', async () => {
    const stranger = await signIn(ctx);
    const waiting = await buyer('delivered');
    for (const who of [stranger, waiting]) {
      expect((await mine('get', who)).body).toEqual({ canReview: false, review: null });
      const res = await mine('put', who, { rating: 5 });
      expect(res.status).toBe(403);
      expect(res.body.error.code).toBe('NOT_PURCHASED');
    }
    const url = `${API}/products/${productId}/reviews/me`;
    expect((await request(ctx.app).put(url).send({ rating: 5 })).status).toBe(401);
    expect((await list()).body.items).toEqual([]);
  });

  it('are averaged, listed newest first and hide who wrote them', async () => {
    const first = await buyer();
    const second = await buyer();
    const third = await buyer();
    expect((await mine('put', first, { rating: 5, comment: ' Good ' })).body).toMatchObject({
      rating: 5,
      comment: 'Good',
      authorName: 'Test C.',
    });
    await mine('put', second, { rating: 4 });
    await mine('put', third, { rating: 4 });
    ctx.db
      .prepare(`UPDATE reviews SET created_at = '2020-01-01T00:00:00.000Z' WHERE user_id = ?`)
      .run(first.id);

    expect(await product()).toMatchObject({ rating: 4.3, ratingCount: 3 });
    const page = (await list('?limit=2&page=2')).body;
    expect(page.pagination).toEqual({ page: 2, limit: 2, total: 3, totalPages: 2 });
    expect(page.items).toHaveLength(1);
    expect(page.items[0].comment).toBe('Good');
    const text = JSON.stringify((await list()).body);
    expect(text).not.toContain(first.email);
    expect(text).not.toContain(first.id);
  });

  it('are counted per star and can be filtered by them', async () => {
    const none = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
    expect((await list()).body.ratingCounts).toEqual(none);
    for (const rating of [5, 5, 2]) await mine('put', await buyer(), { rating });

    const { body } = await list('?rating=5&limit=1');
    expect(body.items).toMatchObject([{ rating: 5 }]);
    expect(body.pagination.total).toBe(2);
    expect(body.ratingCounts).toEqual({ ...none, 2: 1, 5: 2 });
    expect((await list('?rating=6')).status).toBe(400);
  });

  it('are replaced when sent again, and leave the average when deleted', async () => {
    const customer = await buyer();
    const { body: before } = await mine('put', customer, { rating: 1, comment: 'Late' });
    const { body: after } = await mine('put', customer, { rating: 5 });
    expect(after).toMatchObject({ id: before.id, createdAt: before.createdAt, comment: '' });
    expect(await product()).toMatchObject({ rating: 5, ratingCount: 1 });

    expect((await mine('delete', customer)).status).toBe(204);
    expect((await mine('delete', customer)).status).toBe(204);
    expect((await mine('get', customer)).body).toEqual({ canReview: true, review: null });
    expect(await product()).toMatchObject({ rating: 0, ratingCount: 0 });
  });

  it('can be removed by an admin only', async () => {
    const customer = await buyer();
    const { id } = (await mine('put', customer, { rating: 1, comment: 'Rude words' })).body;
    const remove = (who: TestSession) =>
      request(ctx.app).delete(`${API}/admin/reviews/${id}`).set(who.auth);
    expect((await remove(customer)).status).toBe(403);
    expect((await remove(admin)).status).toBe(204);
    expect((await remove(admin)).status).toBe(404);
    expect(await product()).toMatchObject({ rating: 0, ratingCount: 0 });
  });

  it('refuse other scores, long comments and unknown products', async () => {
    const customer = await buyer();
    const bodies = [{}, { rating: 0 }, { rating: 6 }, { rating: 4.5 }, { rating: '5' }];
    for (const body of [...bodies, { rating: 5, comment: 'x'.repeat(501) }]) {
      expect((await mine('put', customer, body)).status).toBe(400);
    }
    expect((await request(ctx.app).get(`${API}/products/none/reviews`)).status).toBe(404);
  });
});
