import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createAdmin } from '../../src/cli/create-admin.js';
import { API, createTestApp } from '../support/app.js';
import { PASSWORD, signIn } from '../support/factories.js';

const env = {
  ADMIN_EMAIL: 'Owner@Example.com',
  ADMIN_PASSWORD: PASSWORD,
  ADMIN_PHONE: '0912345678',
};

describe('create-admin', () => {
  it('creates an account that can use admin routes', async () => {
    const { app, services } = createTestApp();
    expect(await createAdmin(services.auth, env)).toBe('owner@example.com');

    const login = await request(app)
      .post(`${API}/auth/login`)
      .send({ email: 'owner@example.com', password: PASSWORD });
    expect(login.body.user.role).toBe('admin');
    const orders = await request(app)
      .get(`${API}/admin/orders`)
      .set('Authorization', `Bearer ${login.body.accessToken}`);
    expect(orders.status).toBe(200);
  });

  it('leaves an existing account alone', async () => {
    const ctx = createTestApp();
    const customer = await signIn(ctx);
    await expect(
      createAdmin(ctx.services.auth, { ...env, ADMIN_EMAIL: customer.email }),
    ).rejects.toThrow('already registered');
    const me = await request(ctx.app).get(`${API}/me`).set(customer.auth);
    expect(me.body.role).toBe('customer');
  });

  it('names what is missing or invalid', async () => {
    const { services } = createTestApp();
    await expect(
      createAdmin(services.auth, { ADMIN_EMAIL: 'nope', ADMIN_PASSWORD: 'short' }),
    ).rejects.toThrow(/ADMIN_EMAIL[\s\S]*ADMIN_PASSWORD[\s\S]*ADMIN_PHONE/);
  });
});
