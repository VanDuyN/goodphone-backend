import jwt from 'jsonwebtoken';
import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { createQueries } from '../../../src/db/index.js';
import { UserRepository } from '../../../src/modules/auth/repository.js';
import { API, createTestApp, type TestContext } from '../../support/app.js';
import { PASSWORD, signIn } from '../../support/factories.js';

const newcomer = {
  email: 'An.Nguyen@Example.com',
  password: 'long-enough',
  firstName: ' An ',
  lastName: 'Nguyen',
  phone: '+84912345678',
};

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

describe('register', () => {
  it('creates a customer, signs in and stores no plain password', async () => {
    const res = await post('/auth/register', { ...newcomer, role: 'admin' });
    expect(res.status).toBe(201);
    expect(res.body.user).toMatchObject({
      email: 'an.nguyen@example.com',
      firstName: 'An',
      phone: '0912345678',
      role: 'customer',
    });
    expect(res.body.expiresIn).toBe(3600);
    expect(JSON.stringify(res.body)).not.toContain('password');
    expect(JSON.stringify(ctx.db.prepare('SELECT * FROM users').all())).not.toContain(
      newcomer.password,
    );
    expect((await getMe(res.body.accessToken)).status).toBe(200);
  });

  it('refuses an email that is taken, in any letter case', async () => {
    await post('/auth/register', newcomer);
    const res = await post('/auth/register', { ...newcomer, email: 'AN.NGUYEN@example.com' });
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('EMAIL_TAKEN');
  });

  it('names every invalid field', async () => {
    const res = await post('/auth/register', {
      email: 'nope',
      password: 'short',
      firstName: ' ',
      lastName: 'x'.repeat(31),
      phone: '12345',
    });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
    const fields = res.body.error.details.map((issue: { field: string }) => issue.field);
    expect(new Set(fields)).toEqual(
      new Set(['email', 'password', 'firstName', 'lastName', 'phone']),
    );
  });
});

describe('login', () => {
  it('accepts the right password and rejects the wrong one', async () => {
    await post('/auth/register', newcomer);
    const good = await post('/auth/login', { email: newcomer.email, password: newcomer.password });
    expect(good.status).toBe(200);
    const bad = await post('/auth/login', { email: newcomer.email, password: 'wrong-password' });
    expect(bad.status).toBe(401);
    const unknown = await post('/auth/login', { email: 'no@example.com', password: 'whatever' });
    expect(unknown.body).toEqual(bad.body);
    expect(bad.body.error.code).toBe('INVALID_CREDENTIALS');
  });
});

describe('access token', () => {
  it('is required and must be genuine', async () => {
    expect((await request(ctx.app).get(`${API}/me`)).status).toBe(401);
    expect((await getMe('garbage')).body.error.code).toBe('UNAUTHORIZED');

    const { id } = await signIn(ctx);
    const claims = { ver: 0 };
    const options = { subject: id, issuer: 'goodphone-backend' };
    const forged = jwt.sign(claims, 'another-secret', options);
    expect((await getMe(forged)).status).toBe(401);
    const unsigned = jwt.sign(claims, '', { ...options, algorithm: 'none' });
    expect((await getMe(unsigned)).status).toBe(401);
    const expired = jwt.sign(claims, ctx.config.jwtSecret, { ...options, expiresIn: -1 });
    expect((await getMe(expired)).body.error.code).toBe('TOKEN_EXPIRED');
  });

  it('stops working when the account is gone', async () => {
    const { id, accessToken } = await signIn(ctx);
    ctx.db.prepare('DELETE FROM users WHERE id = ?').run(id);
    expect((await getMe(accessToken)).status).toBe(401);
  });
});

describe('refresh and logout', () => {
  it('rotates the refresh token and ends the sign-in when an old one comes back', async () => {
    const { refreshToken } = await signIn(ctx);
    const first = await post('/auth/refresh', { refreshToken });
    expect(first.status).toBe(200);
    expect(first.body.refreshToken).not.toBe(refreshToken);

    const longAgo = new Date(Date.now() - 31_000).toISOString();
    ctx.db.prepare('UPDATE refresh_tokens SET used_at = ? WHERE used_at IS NOT NULL').run(longAgo);
    const replay = await post('/auth/refresh', { refreshToken });
    expect(replay.status).toBe(401);
    expect(replay.body.error.code).toBe('INVALID_REFRESH_TOKEN');
    const next = await post('/auth/refresh', { refreshToken: first.body.refreshToken });
    expect(next.status).toBe(401);
  });

  it('answers a retry when the first answer was lost', async () => {
    const { refreshToken } = await signIn(ctx);
    const lost = await post('/auth/refresh', { refreshToken });
    const retry = await post('/auth/refresh', { refreshToken });
    expect(retry.status).toBe(200);
    expect(retry.body.refreshToken).not.toBe(lost.body.refreshToken);
    const next = await post('/auth/refresh', { refreshToken: retry.body.refreshToken });
    expect(next.status).toBe(200);
  });

  it('refuses an expired refresh token', async () => {
    const { refreshToken } = await signIn(ctx);
    ctx.db.prepare('UPDATE refresh_tokens SET expires_at = ?').run('2020-01-01T00:00:00.000Z');
    expect((await post('/auth/refresh', { refreshToken })).status).toBe(401);
  });

  it('logs out one device and leaves the others', async () => {
    const phone = await signIn(ctx);
    const tablet = await post('/auth/login', { email: phone.email, password: PASSWORD });
    const logout = await post('/auth/logout', { refreshToken: phone.refreshToken });
    expect(logout.status).toBe(204);
    expect((await post('/auth/logout', { refreshToken: 'unknown' })).status).toBe(204);
    expect((await post('/auth/refresh', { refreshToken: phone.refreshToken })).status).toBe(401);
    const other = await post('/auth/refresh', { refreshToken: tablet.body.refreshToken });
    expect(other.status).toBe(200);
  });
});

describe('two requests at once', () => {
  it('refuses a sign-in or second change that started with the old password', async () => {
    const { id, auth, email } = await signIn(ctx);
    const users = new UserRepository(createQueries(ctx.db));
    const { auth: service } = ctx.services;
    const before = users.findById(id);
    if (!before) throw new Error('missing user');

    const login = service.login({ email, password: PASSWORD });
    const change = service.changePassword(before, {
      currentPassword: PASSWORD,
      newPassword: 'second-password',
    });
    users.updatePassword(id, 'replaced meanwhile', before.updated_at);

    await expect(login).rejects.toMatchObject({ code: 'INVALID_CREDENTIALS' });
    await expect(change).rejects.toMatchObject({ code: 'INVALID_CREDENTIALS' });
    expect(users.findById(id)?.password_hash).toBe('replaced meanwhile');
    expect((await request(ctx.app).get(`${API}/me`).set(auth)).status).toBe(401);
  });
});
