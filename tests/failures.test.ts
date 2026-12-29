import request from 'supertest';
import { beforeAll, describe, expect, it } from 'vitest';
import { documentedRoutes } from '../src/openapi.js';
import { API, createTestApp, type TestContext } from './support/app.js';
import {
  addProduct,
  placeOrder,
  sampleProduct,
  signIn,
  type TestSession,
} from './support/factories.js';

// `support/setup.ts` also checks that each of these answers is described for its route.

let ctx: TestContext;
let admin: TestSession;

beforeAll(async () => {
  ctx = createTestApp();
  admin = await signIn(ctx, 'admin');
});

const nameOf = (route: { method: string; path: string }) =>
  `${route.method.toUpperCase()} ${route.path}`;
const table = (routes: typeof documentedRoutes) =>
  routes.map((route) => [nameOf(route), route] as const);

const withBody = documentedRoutes.filter(({ body }) => body);
const withQuery = documentedRoutes.filter(({ query }) => query);
const withParameter = documentedRoutes.filter(({ path }) => path.includes(':'));

const call = ({ method, path }: { method: string; path: string }, parameter = 'does-not-exist') => {
  const url = API + path.replace(/:\w+/g, parameter);
  return request(ctx.app)[method as 'get'](url).set(admin.auth);
};

describe('a body', () => {
  it.each(table(withBody))('that cannot be read is refused by %s', async (_name, route) => {
    const broken = await call(route).type('json').send('{"email": ');
    expect([broken.status, broken.body.error.code]).toEqual([400, 'INVALID_JSON']);

    const large = await call(route).send({ note: 'x'.repeat(200_000) });
    expect([large.status, large.body.error.code]).toEqual([413, 'BODY_TOO_LARGE']);
  });

  it('in an unknown encoding is refused', async () => {
    const res = await request(ctx.app)
      .post(`${API}/auth/login`)
      .set('Content-Type', 'application/json; charset=klingon')
      .send('{}');
    expect([res.status, res.body.error.code]).toEqual([400, 'INVALID_BODY']);
  });

  it('that says it is compressed and is not is refused', async () => {
    const res = await request(ctx.app)
      .post(`${API}/auth/login`)
      .set({ 'Content-Type': 'application/json', 'Content-Encoding': 'gzip' })
      .send('{}');
    expect([res.status, res.body.error.code]).toEqual([400, 'INVALID_BODY']);
  });

  it.each(table(withBody))('of the wrong type is refused by %s', async (_name, route) => {
    for (const body of ['[]', '[null]', '{"items": 1, "email": {}, "productId": []}']) {
      const { status } = await call(route).type('json').send(body);
      expect(status, body).toBeGreaterThanOrEqual(400);
      expect(status, body).toBeLessThan(500);
    }
  });
});

describe('a query', () => {
  it.each(table(withQuery))('that makes no sense does not break %s', async (_name, route) => {
    const queries = [
      'page=0',
      'page=1e99',
      'page=1000000&limit=100',
      'page=1&page=2',
      'limit=-1',
      'q=%00',
      'q=a&q=b',
      `q=${encodeURIComponent('\'";--%_\\')}`,
      `q=${'x'.repeat(5000)}`,
      'from=2026-02-30&to=yesterday',
      'from=0000-01-01&to=0000-01-01',
      'from=9999-12-31&to=9999-12-31',
      'page[$gt]=1',
    ];
    for (const query of queries) {
      const { status } = await call(route).query(query);
      expect(status, query).toBeLessThan(500);
    }
  });
});

describe('an id', () => {
  it.each(table(withParameter))('that nobody has gives an error in %s', async (_name, route) => {
    for (const id of ['does-not-exist', '%00', '..%2F..%2Fetc', "'%20OR%201=1", 'x'.repeat(3000)]) {
      const { status } = await call(route, id).send(route.body ? {} : undefined);
      // Taking away what is not there has the wanted result, so these two succeed.
      const harmless = ['removeFavourite', 'removeStockAlert'].includes(route.id) ? [204] : [];
      expect([400, 404, ...harmless], id).toContain(status);
    }
  });
});

describe('two requests at the same moment', () => {
  it('register one account for an address', async () => {
    const register = () =>
      request(ctx.app).post(`${API}/auth/register`).send({
        email: 'twice@example.com',
        password: 'test-password',
        firstName: 'An',
        lastName: 'Nguyen',
        phone: '0912345678',
      });
    const answers = await Promise.all([register(), register(), register()]);
    expect(answers.map(({ status }) => status).sort()).toEqual([201, 409, 409]);
  });

  it('move an order one step, by two admins', async () => {
    const second = await signIn(ctx, 'admin');
    const productId = await addProduct(ctx, admin);
    const order = await placeOrder(ctx, { items: [{ productId, quantity: 1 }] });
    const confirm = ({ auth }: TestSession) =>
      request(ctx.app)
        .post(`${API}/admin/orders/${order.body.id}/advance`)
        .set(auth)
        .send({ from: 'pending' });
    const answers = await Promise.all([confirm(admin), confirm(second)]);
    expect(answers.map(({ status }) => status).sort()).toEqual([200, 409]);
  });

  it('keep the edits of both admins when they change different fields', async () => {
    const second = await signIn(ctx, 'admin');
    const id = await addProduct(ctx, admin);
    const edit = ({ auth }: TestSession, change: object) =>
      request(ctx.app).patch(`${API}/admin/products/${id}`).set(auth).send(change);
    await Promise.all([edit(admin, { price: 5_000_000 }), edit(second, { stock: 7 })]);
    const { body } = await request(ctx.app).get(`${API}/products/${id}`);
    expect(body).toMatchObject({ price: 5_000_000, stock: 7, name: sampleProduct.name });
  });
});
