import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { API, createTestApp, type TestContext } from '../../support/app.js';
import { PASSWORD, signIn } from '../../support/factories.js';

let ctx: TestContext;
const post = (path: string, body: object) =>
  request(ctx.app)
    .post(API + path)
    .send(body);
const getMe = (token: string) =>
  request(ctx.app).get(`${API}/me`).set('Authorization', `Bearer ${token}`);

beforeEach(() => {
  ctx = createTestApp();
});

describe('profile', () => {
  it('changes only the fields that were sent', async () => {
    const { auth, email } = await signIn(ctx);
    const res = await request(ctx.app)
      .patch(`${API}/me`)
      .set(auth)
      .send({ firstName: 'Binh', role: 'admin', email: 'x@example.com' });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      firstName: 'Binh',
      lastName: 'customer',
      role: 'customer',
      email,
    });
    const empty = await request(ctx.app).patch(`${API}/me`).set(auth).send({});
    expect(empty.status).toBe(400);
  });

  it('ends every session when the password changes', async () => {
    const { auth, email, accessToken, refreshToken } = await signIn(ctx);
    const change = (currentPassword: string) =>
      request(ctx.app)
        .post(`${API}/me/password`)
        .set(auth)
        .send({ currentPassword, newPassword: 'brand-new-password' });

    expect((await change('wrong')).body.error.code).toBe('INVALID_CREDENTIALS');
    expect((await change(PASSWORD)).status).toBe(204);
    expect((await getMe(accessToken)).status).toBe(401);
    expect((await post('/auth/refresh', { refreshToken })).status).toBe(401);
    expect((await post('/auth/login', { email, password: PASSWORD })).status).toBe(401);
    const login = await post('/auth/login', { email, password: 'brand-new-password' });
    expect(login.status).toBe(200);
  });
});
