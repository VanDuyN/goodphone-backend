import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';
import { createApp } from '../../src/app.js';
import { createLogger } from '../../src/lib/logger.js';
import { API, createTestApp } from '../support/app.js';
import { signIn } from '../support/factories.js';

/** The app of a test, with its log kept in memory. */
function withLog(ctx = createTestApp()) {
  const lines: string[] = [];
  const logger = createLogger('info', { write: (line) => void lines.push(line) });
  return { ctx, lines, app: createApp({ ...ctx, logger }) };
}

describe('request log', () => {
  it('writes one line per request, without what may be private', async () => {
    const { ctx, app, lines } = withLog();
    const { auth, id: userId } = await signIn(ctx);

    const { headers } = await request(app).get(`${API}/me?q=0912345678`).set(auth);
    await vi.waitFor(() => {
      expect(lines).toHaveLength(1);
    });
    // Reading and writing it again would drop a key that is in the line twice.
    expect(`${JSON.stringify(JSON.parse(lines[0] ?? ''))}\n`).toBe(lines[0]);
    expect(JSON.parse(lines[0] ?? '')).toEqual({
      level: 'info',
      time: expect.stringMatching(/^\d{4}-.*Z$/),
      id: headers['x-request-id'],
      method: 'GET',
      path: `${API}/me`,
      status: 200,
      userId,
      ms: expect.any(Number),
      msg: 'answered',
    });
  });

  it('writes down why something broke, and tells the client nothing more', async () => {
    const { ctx, app, lines } = withLog();
    ctx.db.close();
    const { status, body, headers } = await request(app).get(`${API}/products`);
    expect(status).toBe(500);
    expect(body.error).toEqual({
      code: 'INTERNAL_ERROR',
      message: 'Something went wrong',
      details: [],
    });
    await vi.waitFor(() => {
      expect(lines).toHaveLength(1);
    });
    expect(JSON.parse(lines[0] ?? '')).toMatchObject({
      level: 'error',
      id: headers['x-request-id'],
      status: 500,
      err: { message: expect.stringContaining('not open'), stack: expect.any(String) },
    });
  });

  it('does not take the id from the client', async () => {
    const { app } = withLog();
    const { headers } = await request(app).get('/health').set('X-Request-Id', 'mine');
    expect(headers['x-request-id']).not.toBe('mine');
  });
});
