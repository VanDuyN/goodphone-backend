import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { API, createTestApp, type TestContext } from '../../support/app.js';
import { addProduct, signIn, type TestSession } from '../../support/factories.js';

let ctx: TestContext;
let admin: TestSession;
let small: string;
let large: string;

beforeEach(async () => {
  ctx = createTestApp();
  admin = await signIn(ctx, 'admin');
  const phone = { brand: 'Xiaomi', model: 'Demo Plus' };
  large = await addProduct(ctx, admin, { ...phone, versionName: '256 GB', price: 9000 });
  small = await addProduct(ctx, admin, { ...phone, versionName: '128 GB', price: 8000 });
});

const change = (id: string, body: object) =>
  request(ctx.app).patch(`${API}/admin/products/${id}`).set(admin.auth).send(body);
const versionsOf = async (id: string) =>
  (await request(ctx.app).get(`${API}/products/${id}`)).body.versions.map(
    (version: { id: string }) => version.id,
  );

describe('versions of a phone', () => {
  it('are listed with each of them, cheapest first', async () => {
    const { body } = await request(ctx.app).get(`${API}/products/${large}`);
    expect(body).toMatchObject({ model: 'Demo Plus', versionName: '256 GB' });
    expect(body.versions).toEqual([
      expect.objectContaining({ id: small, versionName: '128 GB', price: 8000 }),
      expect.objectContaining({ id: large, versionName: '256 GB', price: 9000 }),
    ]);
  });

  it('belong together by brand and model, whatever the case', async () => {
    const model = 'demo plus';
    const third = await addProduct(ctx, admin, { brand: 'xiaomi', model, versionName: '1 TB' });
    const other = await addProduct(ctx, admin, { brand: 'OPPO', model, versionName: '1 TB' });
    const alone = await addProduct(ctx, admin, { brand: 'Xiaomi' });
    expect((await versionsOf(small)).sort()).toEqual([small, large, third].sort());
    expect(await versionsOf(other)).toEqual([other]);
    expect(await versionsOf(alone)).toEqual([]);
  });

  it('leave out what is hidden or deleted, except for admins', async () => {
    await change(large, { isHidden: true });
    expect(await versionsOf(small)).toEqual([small]);
    const stored = await request(ctx.app).get(`${API}/admin/products/${small}`).set(admin.auth);
    expect(stored.body.versions).toHaveLength(2);

    await request(ctx.app).delete(`${API}/admin/products/${large}`).set(admin.auth);
    expect((await change(small, { price: 7000 })).body.versions).toHaveLength(1);
  });

  it('are not suggested as related phones', async () => {
    const other = await addProduct(ctx, admin, { brand: 'Xiaomi' });
    const { body } = await request(ctx.app).get(`${API}/products/${small}/related`);
    expect(body.items.map((item: { id: string }) => item.id)).toEqual([other]);
  });

  it('need both a model and a name, and leave the model with null', async () => {
    const half = await change(small, { versionName: null });
    expect(half.status).toBe(400);
    expect(half.body.error.details[0].field).toBe('versionName');
    expect((await change(small, { model: null })).body.error.details[0].field).toBe('model');

    const left = await change(small, { model: null, versionName: null });
    expect(left.body).toMatchObject({ model: null, versionName: null, versions: [] });
    expect(await versionsOf(large)).toEqual([large]);
  });
});
