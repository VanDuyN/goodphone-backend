import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { API, createTestApp } from '../../support/app.js';
import { addProduct, delivery, PNG, signIn } from '../../support/factories.js';

let ctx: ReturnType<typeof createTestApp>;
let admin: Awaited<ReturnType<typeof signIn>>;
let customer: Awaited<ReturnType<typeof signIn>>;
let shown: string;
let hidden: string;

const get = (path: string, auth = {}) => request(ctx.app).get(`${API}${path}`).set(auth);
const hide = (isHidden: boolean) =>
  request(ctx.app)
    .patch(`${API}/admin/products/${hidden}`)
    .set(admin.auth)
    .send({ isHidden })
    .expect(200);
const idsOf = async (path: string, auth = {}) => {
  const { items } = (await get(path, auth).expect(200)).body as { items: { id: string }[] };
  return items.map(({ id }) => id);
};

beforeEach(async () => {
  ctx = createTestApp();
  admin = await signIn(ctx, 'admin');
  customer = await signIn(ctx);
  shown = await addProduct(ctx, admin, { brand: 'Nokia', stock: 3 });
  hidden = await addProduct(ctx, admin, { brand: 'Vertu', stock: 3 });
});

describe('a hidden product', () => {
  it('is found by nobody but admins', async () => {
    await hide(true);

    expect(await idsOf('/products')).toEqual([shown]);
    expect(await idsOf('/products?brand=other&maxStock=5')).toEqual([shown]);
    expect(await idsOf(`/products/${shown}/related`)).toEqual([]);
    expect((await get('/brands')).body).toEqual({ items: [{ name: 'Nokia', productCount: 1 }] });
    const home = (await get('/products/home')).body as { sections: { items: unknown[] }[] };
    expect(home.sections[0]?.items).toHaveLength(1);
    for (const path of ['', '/related', '/reviews']) {
      await get(`/products/${hidden}${path}`, admin.auth).expect(404);
    }

    expect(await idsOf('/admin/products', admin.auth)).toHaveLength(2);
    expect(await idsOf('/admin/products?isHidden=true', admin.auth)).toEqual([hidden]);
    expect(await idsOf('/admin/products?isHidden=false', admin.auth)).toEqual([shown]);
    const { body } = await get(`/admin/products/${hidden}`, admin.auth).expect(200);
    expect(body).toMatchObject({ id: hidden, isHidden: true });
  });

  it('cannot be bought, and returns to carts and favourites when shown again', async () => {
    const item = { productId: hidden, quantity: 1 };
    const addToCart = () =>
      request(ctx.app).post(`${API}/cart/items`).set(customer.auth).send(item);
    await addToCart().expect(200);
    await request(ctx.app).put(`${API}/me/favourites/${hidden}`).set(customer.auth).expect(204);
    const cart = async () =>
      ((await get('/cart', customer.auth)).body as { items: unknown[] }).items.length;
    const order = (body: object) =>
      request(ctx.app)
        .post(`${API}/orders`)
        .set(customer.auth)
        .send({ ...delivery, ...body });

    await hide(true);
    expect(await cart()).toBe(0);
    expect(await idsOf('/me/favourites', customer.auth)).toEqual([]);
    const refused = await order({ items: [item] });
    expect(refused.status).toBe(409);
    expect(refused.body.error.code).toBe('PRODUCT_UNAVAILABLE');
    await addToCart().expect(404);

    await hide(false);
    expect(await cart()).toBe(1);
    expect(await idsOf('/me/favourites', customer.auth)).toEqual([hidden]);
    await order({ items: [item] }).expect(201);
  });

  it('can be edited like any other', async () => {
    await hide(true);
    const url = `${API}/admin/products/${hidden}`;

    const priced = await request(ctx.app).patch(url).set(admin.auth).send({ price: 5000 });
    expect(priced.body).toMatchObject({ price: 5000, isHidden: true });
    const photo = await request(ctx.app)
      .post(`${url}/photos`)
      .set(admin.auth)
      .attach('image', PNG, 'back.png');
    expect(photo.body.photos).toHaveLength(1);
    await request(ctx.app)
      .put(`${url}/image`)
      .set(admin.auth)
      .attach('image', PNG, 'front.png')
      .expect(200);
    const { items } = (await get(`/admin/products/${hidden}/history`, admin.auth)).body;
    expect(items.at(-2).changes).toEqual([{ field: 'isHidden', from: false, to: true }]);

    await request(ctx.app).delete(url).set(admin.auth).expect(204);
    await get(`/admin/products/${hidden}`, admin.auth).expect(404);
  });
});

it('can be hidden from the start', async () => {
  const id = await addProduct(ctx, admin, { isHidden: true });
  await get(`/products/${id}`).expect(404);
});
