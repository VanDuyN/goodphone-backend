import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { API, createTestApp, type TestContext } from '../../support/app.js';
import { PASSWORD, signIn, type TestSession } from '../../support/factories.js';

let ctx: TestContext;
let admin: TestSession;
let customer: TestSession;

beforeEach(async () => {
  ctx = createTestApp();
  admin = await signIn(ctx, 'admin');
  customer = await signIn(ctx);
});

const change = (action: 'block' | 'unblock', id: string, who = admin) =>
  request(ctx.app).post(`${API}/admin/customers/${id}/${action}`).set(who.auth);
const login = (password = PASSWORD) =>
  request(ctx.app).post(`${API}/auth/login`).send({ email: customer.email, password });
const me = (who: TestSession) => request(ctx.app).get(`${API}/me`).set(who.auth);
const refresh = (refreshToken: string) =>
  request(ctx.app).post(`${API}/auth/refresh`).send({ refreshToken });

describe('blocking a customer', () => {
  it('ends every sign-in and refuses the next one', async () => {
    const res = await change('block', customer.id);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ id: customer.id, isBlocked: true });

    expect((await me(customer)).status).toBe(401);
    expect((await refresh(customer.refreshToken)).status).toBe(401);
    const refused = await login();
    expect(refused.status).toBe(403);
    expect(refused.body.error.code).toBe('ACCOUNT_BLOCKED');
  });

  it('is not told to someone who does not know the password', async () => {
    await change('block', customer.id);
    const res = await login('wrong-password');
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('INVALID_CREDENTIALS');
  });

  it('can be undone, but old tokens stay invalid', async () => {
    await change('block', customer.id);
    expect((await change('unblock', customer.id)).body.isBlocked).toBe(false);
    expect((await login()).status).toBe(200);
    expect((await me(customer)).status).toBe(401);
  });

  it('may be repeated and shows in the filter of the list', async () => {
    const other = await signIn(ctx);
    const ids = async (query: string) => {
      const res = await request(ctx.app).get(`${API}/admin/customers${query}`).set(admin.auth);
      return res.body.items.map((item: { id: string }) => item.id);
    };
    await change('unblock', customer.id);
    await change('block', customer.id);
    expect((await change('block', customer.id)).status).toBe(200);
    expect(await ids('?isBlocked=true')).toEqual([customer.id]);
    expect(await ids('?isBlocked=false')).toEqual([other.id]);
    expect(await ids('')).toHaveLength(2);
  });

  it('is for admins, and never against an admin', async () => {
    expect((await change('block', admin.id)).status).toBe(404);
    expect((await change('block', 'nope')).status).toBe(404);
    expect((await change('block', admin.id, customer)).status).toBe(403);
    expect((await me(admin)).status).toBe(200);
  });
});
