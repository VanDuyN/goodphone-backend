import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';
import { createApp } from '../../src/app.js';
import { loadConfig } from '../../src/config.js';
import { API, createTestApp, signIn } from '../support/app.js';

describe('request log', () => {
  it('writes one line per request, without the query string', async () => {
    const ctx = createTestApp();
    const { auth, id: userId } = await signIn(ctx);
    const lines: string[] = [];
    const app = createApp({ ...ctx, log: (line) => lines.push(line) });

    const { headers } = await request(app).get(`${API}/me?q=0912345678`).set(auth);
    await vi.waitFor(() => {
      expect(lines).toHaveLength(1);
    });
    expect(JSON.parse(lines[0] ?? '')).toMatchObject({
      id: headers['x-request-id'],
      method: 'GET',
      path: `${API}/me`,
      status: 200,
      userId,
    });
    expect(lines[0]).not.toContain('0912345678');
  });

  it('names the request when something breaks, and tells the client nothing more', async () => {
    const { app, db } = createTestApp();
    const print = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    db.close();
    const { status, body, headers } = await request(app).get(`${API}/products`);
    expect(status).toBe(500);
    expect(body.error).toEqual({
      code: 'INTERNAL_ERROR',
      message: 'Something went wrong',
      details: [],
    });
    expect(print.mock.calls[0]?.[0]).toContain(headers['x-request-id']);
    print.mockRestore();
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

  it.each(['*', 'https://admin.example.com/', 'admin.example.com'])('refuses %s', (origins) => {
    expect(() => loadConfig({ CORS_ORIGINS: origins })).toThrow();
  });
});
