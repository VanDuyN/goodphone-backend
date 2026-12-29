import request from 'supertest';
import { expect, it } from 'vitest';
import { API, createTestApp } from '../../support/app.js';
import { addProduct, placeOrder, PNG, signIn } from '../../support/factories.js';

it('tells who changed what about a product, also after it was deleted', async () => {
  const ctx = createTestApp();
  const admin = await signIn(ctx, 'admin');
  const customer = await signIn(ctx);
  const id = await addProduct(ctx, admin, { price: 1000, stock: 5 });
  const url = `${API}/admin/products/${id}`;
  const history = async (query = '') =>
    (await request(ctx.app).get(`${url}/history${query}`).set(admin.auth)).body;
  const change = (body: object) => request(ctx.app).patch(url).set(admin.auth).send(body);

  await change({ price: 900, originalPrice: 1000, stock: 5, specs: { ram: '12 GB' } });
  await change({ price: 900 });
  expect((await change({ stock: 1, expectedStock: 4 })).status).toBe(409);
  await placeOrder(ctx, { items: [{ productId: id, quantity: 1 }] });
  await request(ctx.app).put(`${url}/image`).set(admin.auth).attach('image', PNG, 'phone.png');
  await request(ctx.app).delete(url).set(admin.auth);

  const { items, pagination } = await history();
  expect(items.map((event: { action: string }) => event.action)).toEqual([
    'deleted',
    'changed',
    'changed',
    'created',
  ]);
  expect(items[1].changes).toEqual([
    { field: 'imageUrl', from: null, to: expect.stringContaining('/uploads/') as string },
  ]);
  expect(items[2].changes).toEqual([
    { field: 'price', from: 1000, to: 900 },
    { field: 'originalPrice', from: null, to: 1000 },
    { field: 'specs.ram', from: '8 GB', to: '12 GB' },
  ]);
  expect(items[2].name).toEqual(expect.any(String));
  expect(pagination.total).toBe(4);
  expect((await history('?limit=1&page=4')).items[0].action).toBe('created');

  const get = (path: string) => request(ctx.app).get(`${API}/admin/products/${path}/history`);
  expect((await get('nothing').set(admin.auth)).status).toBe(404);
  expect((await get(id).set(customer.auth)).status).toBe(403);
});
