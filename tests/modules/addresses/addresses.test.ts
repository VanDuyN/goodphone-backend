import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { API, createTestApp, type TestContext } from '../../support/app.js';
import { signIn, type TestSession } from '../../support/factories.js';

const place = { street: '12 Example Street', ward: 'Ward 1', district: 'District 1' };

let ctx: TestContext;
let customer: TestSession;

beforeEach(async () => {
  ctx = createTestApp();
  customer = await signIn(ctx);
});

const list = async () =>
  (await request(ctx.app).get(`${API}/addresses`).set(customer.auth)).body.items;
const create = (body: object) =>
  request(ctx.app).post(`${API}/addresses`).set(customer.auth).send(body);
const patch = (id: string, body: object, who = customer) =>
  request(ctx.app).patch(`${API}/addresses/${id}`).set(who.auth).send(body);
const remove = (id: string, who = customer) =>
  request(ctx.app).delete(`${API}/addresses/${id}`).set(who.auth);

describe('addresses', () => {
  it('fills in the defaults and makes the first address the default', async () => {
    const res = await create(place);
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({
      ...place,
      label: 'Home',
      city: 'TP. Hồ Chí Minh',
      isDefault: true,
    });
    expect((await create({ ...place, street: ' ' })).status).toBe(400);
  });

  it('always has exactly one default', async () => {
    const home = (await create(place)).body;
    const work = (await create({ ...place, label: 'Work', isDefault: true })).body;
    expect((await list()).map((a: { label: string }) => a.label)).toEqual(['Work', 'Home']);

    expect((await patch(home.id, { isDefault: true })).body.isDefault).toBe(true);
    expect((await patch(home.id, { isDefault: false })).status).toBe(400);
    expect((await list())[1]).toMatchObject({ id: work.id, isDefault: false });

    expect((await remove(home.id)).status).toBe(204);
    expect(await list()).toEqual([{ ...work, isDefault: true }]);
  });

  it('is private to its owner', async () => {
    const { id } = (await create(place)).body;
    const stranger = await signIn(ctx);
    expect((await patch(id, { label: 'Mine' }, stranger)).status).toBe(404);
    expect((await remove(id, stranger)).status).toBe(404);
    expect((await request(ctx.app).get(`${API}/addresses`)).status).toBe(401);
  });

  it('stops at 20 addresses', async () => {
    for (let i = 0; i < 20; i++) expect((await create(place)).status).toBe(201);
    expect((await create(place)).body.error.code).toBe('QUANTITY_LIMIT');
  });
});
