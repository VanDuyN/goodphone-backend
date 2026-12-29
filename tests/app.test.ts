import request from 'supertest';
import { beforeAll, describe, expect, it } from 'vitest';
import { API, createTestApp, type TestContext } from './support/app.js';
import { addPhoto, addProduct, signIn } from './support/factories.js';

describe('application basics', () => {
  it('reports health', async () => {
    const res = await request(createTestApp().app).get('/health');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ status: 'ok' });
  });

  it('is ready only while the database answers', async () => {
    const { app, db } = createTestApp();
    const ready = await request(app).get('/ready');
    expect([ready.status, ready.body]).toEqual([200, { status: 'ready' }]);

    db.close();
    const broken = await request(app).get('/ready');
    expect([broken.status, broken.body.error.code]).toEqual([503, 'NOT_READY']);
    expect((await request(app).get('/health')).status).toBe(200);
  });

  it('answers unknown routes with the shared error shape', async () => {
    const res = await request(createTestApp().app).get('/nope');
    expect(res.status).toBe(404);
    expect(res.body.error).toMatchObject({ code: 'ROUTE_NOT_FOUND', details: [] });
  });

  it('rejects malformed JSON', async () => {
    const res = await request(createTestApp().app)
      .post('/health')
      .set('Content-Type', 'application/json')
      .send('{oops');
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('INVALID_JSON');
  });
});

describe('CORS', () => {
  const allowed = async (origins: string, origin: string) => {
    const { app } = createTestApp({ CORS_ORIGINS: origins });
    const { headers } = await request(app).get('/health').set('Origin', origin);
    return headers['access-control-allow-origin'];
  };

  it('lets in only the pages that are named', async () => {
    const list = 'https://admin.example.com, http://localhost:5173';
    expect(await allowed(list, 'http://localhost:5173')).toBe('http://localhost:5173');
    expect(await allowed(list, 'https://evil.example')).toBeUndefined();
    expect(await allowed('', 'https://admin.example.com')).toBeUndefined();
  });
});

describe('compression', () => {
  let ctx: TestContext;
  let photo: string;
  beforeAll(async () => {
    ctx = createTestApp();
    const admin = await signIn(ctx, 'admin');
    for (let i = 0; i < 10; i++) await addProduct(ctx, admin);
    const id = await addProduct(ctx, admin);
    photo = await addPhoto(ctx, admin, id);
  });

  it('makes a list smaller for clients that ask for it', async () => {
    const list = request(ctx.app).get(`${API}/products`);
    const res = await list.set('Accept-Encoding', 'gzip');
    expect(res.headers['content-encoding']).toBe('gzip');
    expect(res.body.items).toHaveLength(11);
  });

  it('leaves the others and the photos alone', async () => {
    const plain = await request(ctx.app).get(`${API}/products`).set('Accept-Encoding', 'identity');
    expect(plain.headers['content-encoding']).toBeUndefined();
    const file = await request(ctx.app).get(photo).set('Accept-Encoding', 'gzip');
    expect(file.status).toBe(200);
    expect(file.headers['content-encoding']).toBeUndefined();
  });
});

describe('caching', () => {
  it('lets a phone keep the catalogue but check it, and nothing personal', async () => {
    const ctx = createTestApp();
    const first = await request(ctx.app).get(`${API}/products`);
    expect(first.headers['cache-control']).toBe('private, no-cache');
    const again = await request(ctx.app)
      .get(`${API}/products`)
      .set('If-None-Match', first.headers.etag ?? '');
    expect(again.status).toBe(304);

    const { auth } = await signIn(ctx);
    const me = await request(ctx.app).get(`${API}/me`).set(auth);
    expect(me.headers['cache-control']).toBe('no-store');
  });
});
