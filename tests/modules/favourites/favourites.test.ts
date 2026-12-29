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

const call = (method: 'get' | 'put' | 'delete', path = '', who = customer) =>
  request(ctx.app)[method](`${API}/me/favourites${path}`).set(who.auth);

describe('favourites', () => {
  it('are added and removed once, however often it is asked', async () => {
    const id = await addProduct(ctx, admin);
    for (const method of ['put', 'put'] as const) {
      expect((await call(method, `/${id}`)).status).toBe(204);
    }
    const { body } = await call('get');
    expect(body.pagination.total).toBe(1);
    expect(body.items[0]).toMatchObject({ id, name: 'Sample Phone', ratingCount: 0 });
    for (const method of ['delete', 'delete'] as const) {
      expect((await call(method, `/${id}`)).status).toBe(204);
    }
    expect((await call('get')).body.items).toEqual([]);
  });

  it('come newest first, in pages, and skip deleted products', async () => {
    const ids: string[] = [];
    for (const name of ['A', 'B', 'C']) ids.push(await addProduct(ctx, admin, { name }));
    for (const id of ids) await call('put', `/${id}`);
    const age = ctx.db.prepare('UPDATE favourites SET added_at = ? WHERE product_id = ?');
    ids.forEach((id, index) => age.run(`202${index}`, id));

    expect((await call('get', '/ids')).body).toEqual({ productIds: ids.toReversed() });
    const second = (await call('get', '?limit=2&page=2')).body;
    expect(second.items.map((item: { id: string }) => item.id)).toEqual([ids[0]]);

    await request(ctx.app).delete(`${API}/admin/products/${ids[2]}`).set(admin.auth);
    expect((await call('get', '/ids')).body.productIds).toEqual([ids[1], ids[0]]);
    expect((await call('get')).body.pagination.total).toBe(2);
    expect((await call('put', `/${ids[2]}`)).status).toBe(404);
  });

  it('belong to one account and need a sign-in', async () => {
    const id = await addProduct(ctx, admin);
    await call('put', `/${id}`);
    expect((await call('get', '/ids', admin)).body.productIds).toEqual([]);
    await call('delete', `/${id}`, admin);
    expect((await call('get', '/ids')).body.productIds).toEqual([id]);
    expect((await request(ctx.app).get(`${API}/me/favourites`)).status).toBe(401);
  });
});
