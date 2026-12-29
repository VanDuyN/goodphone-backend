import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createTestApp } from './support/app.js';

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
