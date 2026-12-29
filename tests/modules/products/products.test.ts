import { existsSync } from 'node:fs';
import { basename, join } from 'node:path';
import request from 'supertest';
import { beforeAll, describe, expect, it } from 'vitest';
import { API, createTestApp, type TestContext } from '../../support/app.js';
import {
  addProduct,
  placeOrder,
  sampleProduct,
  signIn,
  type TestSession,
  PNG,
} from '../../support/factories.js';

let ctx: TestContext;
let admin: TestSession;
const get = (path: string) => request(ctx.app).get(API + path);
const names = (body: { items: { name: string }[] }) => body.items.map((item) => item.name);

async function freshShop() {
  ctx = createTestApp();
  admin = await signIn(ctx, 'admin');
}

describe('product list', () => {
  beforeAll(async () => {
    await freshShop();
    await addProduct(ctx, admin, { name: 'Alpha 1', brand: 'Xiaomi', price: 3_000_000 });
    await addProduct(ctx, admin, { name: 'Beta 100%', brand: 'iPhone', price: 9_000_000 });
    await addProduct(ctx, admin, { name: 'Gamma', brand: 'Samsung', price: 6_000_000, stock: 0 });
    await addProduct(ctx, admin, { name: 'Điện thoại Delta', brand: 'Nokia', price: 1_000_000 });
  });

  it('pages without overlap', async () => {
    const first = await get('/products?limit=3&sort=name');
    const second = await get('/products?limit=3&sort=name&page=2');
    expect(first.body.pagination).toEqual({ page: 1, limit: 3, total: 4, totalPages: 2 });
    expect([...names(first.body), ...names(second.body)]).toEqual([
      'Alpha 1',
      'Beta 100%',
      'Điện thoại Delta',
      'Gamma',
    ]);
  });

  it.each([
    ['q=ALPHA', ['Alpha 1']],
    ['q=dien thoai', ['Điện thoại Delta']],
    ['q=%25', ['Beta 100%']],
    ['q=_', []],
    ['brand=xiaomi', ['Alpha 1']],
    ['brand=other', ['Điện thoại Delta']],
    ['minPrice=3000000&maxPrice=6000000&sort=price_desc', ['Gamma', 'Alpha 1']],
    ['minPrice=3000000&maxPrice=&maxStock=&sort=price_desc', ['Beta 100%', 'Gamma', 'Alpha 1']],
    ['inStock=true&sort=price_asc', ['Điện thoại Delta', 'Alpha 1', 'Beta 100%']],
  ])('filters with %s', async (query, expected) => {
    expect(names((await get(`/products?${query}`)).body)).toEqual(expected);
  });

  it('sorts by reviews, and trusts many of them more than one', async () => {
    const rate = (name: string, average: number, count: number) =>
      ctx.db
        .prepare('UPDATE products SET rating = ?, rating_count = ? WHERE name = ?')
        .run(average, count, name);
    rate('Alpha 1', 5, 1);
    rate('Beta 100%', 4.6, 40);
    rate('Gamma', 2, 3);
    expect(names((await get('/products?sort=top_rated')).body)).toEqual([
      'Beta 100%',
      'Alpha 1',
      'Điện thoại Delta',
      'Gamma',
    ]);
  });

  it.each(['limit=0', 'limit=101', 'page=0', 'sort=price', 'minPrice=abc', 'q=a&q=b'])(
    'refuses %s',
    async (query) => {
      expect((await get(`/products?${query}`)).status).toBe(400);
    },
  );

  it('groups the home screen by brand', async () => {
    const { sections } = (await get('/products/home?limit=2')).body;
    expect(sections.map((section: { key: string }) => section.key)).toEqual([
      'all',
      'iPhone',
      'Samsung',
      'Xiaomi',
      'OPPO',
      'other',
    ]);
    expect(sections[0].items).toHaveLength(2);
    expect(sections[4].items).toEqual([]);
    expect(names(sections[5])).toEqual(['Điện thoại Delta']);
  });

  it('counts products per brand', async () => {
    expect((await get('/brands')).body.items).toContainEqual({ name: 'Nokia', productCount: 1 });
  });
});

describe('related products', () => {
  it('suggests phones in stock, the same brand first, then the nearest price', async () => {
    const add = (name: string, brand: string, price: number, stock = 5) =>
      addProduct(ctx, admin, { name, brand, price, stock });
    await freshShop();
    const id = await add('This one', 'OPPO', 5_000_000);
    await add('Same brand, dear', 'OPPO', 20_000_000);
    await add('Same brand, near', 'OPPO', 6_000_000);
    await add('Same brand, sold out', 'OPPO', 5_000_000, 0);
    await add('Other brand, far', 'Nokia', 9_000_000);
    await add('Other brand, near', 'Nokia', 4_000_000);

    const related = (await get(`/products/${id}/related`)).body;
    expect(names(related)).toEqual([
      'Same brand, near',
      'Same brand, dear',
      'Other brand, near',
      'Other brand, far',
    ]);
    expect((await get(`/products/${id}/related?limit=1`)).body.items).toHaveLength(1);
    expect((await get('/products/nothing/related')).status).toBe(404);
  });
});

describe('product administration', () => {
  beforeAll(freshShop);

  it('is closed to visitors and customers', async () => {
    const customer = await signIn(ctx);
    const id = await addProduct(ctx, admin);
    const calls = [
      () => request(ctx.app).post(`${API}/admin/products`).send(sampleProduct),
      () => request(ctx.app).patch(`${API}/admin/products/${id}`).send({ price: 1 }),
      () => request(ctx.app).put(`${API}/admin/products/${id}/image`),
      () => request(ctx.app).delete(`${API}/admin/products/${id}`),
    ];
    for (const call of calls) {
      expect((await call()).status).toBe(401);
      expect((await call().set(customer.auth)).status).toBe(403);
    }
    expect((await get(`/products/${id}`)).body.price).toBe(sampleProduct.price);
  });

  it('creates and edits without touching sales figures', async () => {
    const id = await addProduct(ctx, admin);
    ctx.db.prepare('UPDATE products SET sold = 7, rating = 4.5 WHERE id = ?').run(id);
    const res = await request(ctx.app)
      .patch(`${API}/admin/products/${id}`)
      .set(admin.auth)
      .send({ price: 4_500_000, sold: 0, specs: { ram: '12 GB' } });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ price: 4_500_000, sold: 7, rating: 4.5, stock: 20 });
    expect(res.body.specs).toMatchObject({ ram: '12 GB', screenSize: '6.7 inch', gps: '' });
  });

  it('puts a product on sale and ends the sale', async () => {
    const id = await addProduct(ctx, admin, { price: 5_000_000 });
    const patch = (body: object) =>
      request(ctx.app).patch(`${API}/admin/products/${id}`).set(admin.auth).send(body);
    const onSale = async () => (await get('/products?onSale=true')).body.pagination.total as number;

    expect(await onSale()).toBe(0);
    expect((await patch({ originalPrice: 5_000_000 })).body.error.details[0].field).toBe(
      'originalPrice',
    );
    expect((await patch({ price: 4_000_000, originalPrice: 3_000_000 })).status).toBe(400);
    const sale = await patch({ price: 4_000_000, originalPrice: 5_000_000 });
    expect(sale.body).toMatchObject({ price: 4_000_000, originalPrice: 5_000_000 });
    expect(await onSale()).toBe(1);

    expect((await patch({ stock: 3 })).body.originalPrice).toBe(5_000_000);
    expect((await patch({ price: 5_000_000 })).body.originalPrice).toBeNull();
    await patch({ originalPrice: 6_000_000 });
    expect((await patch({ originalPrice: null })).body.originalPrice).toBeNull();
    expect(await onSale()).toBe(0);
  });

  it('does not overwrite stock that sold while the form was open', async () => {
    const id = await addProduct(ctx, admin, { stock: 10 });
    const save = (body: object) =>
      request(ctx.app).patch(`${API}/admin/products/${id}`).set(admin.auth).send(body);
    await placeOrder(ctx, { items: [{ productId: id, quantity: 3 }], paymentMethod: 'cod' });

    const stale = await save({ name: 'Renamed', stock: 15, expectedStock: 10 });
    expect(stale.status).toBe(409);
    expect(stale.body.error.code).toBe('STOCK_CHANGED');
    const unchanged = await request(ctx.app).get(`${API}/products/${id}`);
    expect(unchanged.body).toMatchObject({ name: 'Sample Phone', stock: 7 });

    expect((await save({ stock: 12, expectedStock: 7 })).body.stock).toBe(12);
    expect((await save({ expectedStock: 12 })).status).toBe(400);
  });

  it('refuses invalid values', async () => {
    const res = await request(ctx.app)
      .post(`${API}/admin/products`)
      .set(admin.auth)
      .send({ name: '', brand: 'X', price: 1.5, stock: -1 });
    expect(res.status).toBe(400);
    expect(res.body.error.details).toHaveLength(3);
  });

  it('hides a deleted product', async () => {
    const id = await addProduct(ctx, admin, { name: 'Gone soon' });
    const remove = () => request(ctx.app).delete(`${API}/admin/products/${id}`).set(admin.auth);
    expect((await remove()).status).toBe(204);
    expect((await remove()).status).toBe(404);
    expect((await get(`/products/${id}`)).status).toBe(404);
    expect(names((await get('/products?q=gone')).body)).toEqual([]);
  });
});

describe('product images', () => {
  beforeAll(freshShop);
  const fileOf = (url: string) => join(ctx.config.uploadDir, basename(url));

  it('takes the product and its image in one form, then replaces the image', async () => {
    const created = await request(ctx.app)
      .post(`${API}/admin/products`)
      .set(admin.auth)
      .field('data', JSON.stringify(sampleProduct))
      .attach('image', PNG, 'phone.png');
    expect(created.status).toBe(201);
    const { id, imageUrl } = created.body;
    expect(imageUrl).toMatch(/^\/uploads\/[\w-]+\.webp$/);

    const served = await request(ctx.app).get(imageUrl);
    expect(served.status).toBe(200);
    expect(served.headers['content-type']).toBe('image/webp');

    const replaced = await request(ctx.app)
      .put(`${API}/admin/products/${id}/image`)
      .set(admin.auth)
      .attach('image', PNG, 'new.png');
    expect(replaced.status).toBe(200);
    expect(replaced.body.imageUrl).not.toBe(imageUrl);
    expect(existsSync(fileOf(imageUrl))).toBe(false);
    expect(existsSync(fileOf(replaced.body.imageUrl))).toBe(true);
  });

  it('refuses files that are not images, are too large, or are missing', async () => {
    const id = await addProduct(ctx, admin);
    const put = () => request(ctx.app).put(`${API}/admin/products/${id}/image`).set(admin.auth);

    const fake = await put().attach('image', Buffer.from('<script>'), 'photo.png');
    expect(fake.status).toBe(400);
    expect(fake.body.error.code).toBe('INVALID_UPLOAD');

    const big = Buffer.concat([PNG, Buffer.alloc(5 * 1024 * 1024)]);
    const large = await put().attach('image', big, 'big.png');
    expect(large.status).toBe(413);
    expect(large.body.error.code).toBe('FILE_TOO_LARGE');

    expect((await put()).body.error.code).toBe('INVALID_UPLOAD');
    const broken = await put()
      .set('Content-Type', 'multipart/form-data; boundary=x')
      .send('--x\r\nContent-Disposition: form-data; name="image"; filename="a.png"\r\n\r\nabc');
    expect(broken.status).toBe(400);
  });

  it('names what is wrong with a form', async () => {
    const post = () => request(ctx.app).post(`${API}/admin/products`).set(admin.auth);
    const codes = [
      await post().field('data', '{'),
      await post().field('product', '{}'),
      await post().field('data', '{}').attach('photo', PNG, 'photo.png'),
    ].map((res) => [res.status, res.body.error.code]);
    expect(codes).toEqual([
      [400, 'INVALID_JSON'],
      [400, 'INVALID_UPLOAD'],
      [400, 'INVALID_UPLOAD'],
    ]);
  });

  it('keeps a gallery of at most 8 photos beside the main one', async () => {
    const id = await addProduct(ctx, admin);
    const path = `${API}/admin/products/${id}/photos`;
    const add = () => request(ctx.app).post(path).set(admin.auth).attach('image', PNG, 'side.png');
    const remove = (photoId: string) =>
      request(ctx.app).delete(`${path}/${photoId}`).set(admin.auth);

    // All at once: the limit has to hold for uploads that overlap too.
    const answers = await Promise.all(Array.from({ length: 9 }, add));
    expect(answers.map((res) => res.status).sort()).toEqual([...Array<number>(8).fill(201), 409]);
    expect((await add()).body.error.code).toBe('TOO_MANY_PHOTOS');

    const { photos, imageUrl } = (await get(`/products/${id}`)).body;
    expect(imageUrl).toBeNull();
    expect(photos).toHaveLength(8);
    const [first, second] = photos as { id: string; url: string }[];
    if (!first || !second) throw new Error('no photos');

    const other = await addProduct(ctx, admin);
    const elsewhere = `${API}/admin/products/${other}/photos/${first.id}`;
    expect((await request(ctx.app).delete(elsewhere).set(admin.auth)).status).toBe(404);
    expect((await remove(first.id)).status).toBe(204);
    expect((await remove(first.id)).status).toBe(404);
    expect(existsSync(fileOf(first.url))).toBe(false);

    expect(existsSync(fileOf(second.url))).toBe(true);
    await request(ctx.app).delete(`${API}/admin/products/${id}`).set(admin.auth);
    expect(existsSync(fileOf(second.url))).toBe(false);
  });
});
