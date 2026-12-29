import request from 'supertest';
import { expect, it } from 'vitest';
import { seed } from '../../scripts/seed/seed.js';
import { API, createTestApp } from '../support/app.js';
import { PASSWORD } from '../support/factories.js';

it('fills an empty shop once', async () => {
  const { app, services } = createTestApp();
  const accounts = {
    admin: { email: 'admin@example.com', password: PASSWORD },
    customer: { email: 'customer@example.com', password: PASSWORD },
  };
  expect(await seed(services, accounts)).toEqual({ products: 18, orders: 7 });
  expect(await seed(services, accounts)).toEqual({ products: 0, orders: 0 });

  const { sections } = (await request(app).get(`${API}/products/home`)).body;
  for (const section of sections) expect(section.items.length).toBeGreaterThan(0);
  const image = await request(app).get(sections[0].items[0].imageUrl);
  expect(image.headers['content-type']).toBe('image/webp');

  const login = await request(app).post(`${API}/auth/login`).send(accounts.admin);
  const orders = await request(app)
    .get(`${API}/admin/orders`)
    .set('Authorization', `Bearer ${login.body.accessToken}`);
  const statuses = orders.body.items.map((order: { status: string }) => order.status);
  expect(statuses.sort()).toEqual([
    'cancelled',
    'completed',
    'completed',
    'confirmed',
    'delivered',
    'pending',
    'shipping',
  ]);
});
