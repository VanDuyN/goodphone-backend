import { createQueries } from '../../src/db/index.js';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { hashPassword } from '../../src/lib/password.js';
import { UserRepository, type Role } from '../../src/modules/auth/repository.js';
import type { CreateProductInput } from '../../src/modules/products/schemas.js';
import { API, type TestContext } from './app.js';

export const PASSWORD = 'test-password';

export interface TestSession {
  id: string;
  email: string;
  accessToken: string;
  refreshToken: string;
  /** The header to pass to supertest's `.set()`. */
  auth: { Authorization: string };
}

/** Creates an account in the database and signs in through the API. */
export async function signIn({ app, db }: TestContext, role: Role = 'customer') {
  const id = randomUUID();
  const email = `${id}@example.com`;
  const now = new Date().toISOString();
  new UserRepository(createQueries(db)).insert({
    id,
    email,
    // The cheapest cost keeps the suite fast; real hashes are covered by the register tests.
    password_hash: await hashPassword(PASSWORD, { N: 2, r: 1, p: 1 }),
    first_name: 'Test',
    last_name: role,
    phone: '0912345678',
    role,
    token_version: 0,
    created_at: now,
    updated_at: now,
    blocked_at: null,
  });
  const res = await request(app).post(`${API}/auth/login`).send({ email, password: PASSWORD });
  const { accessToken, refreshToken } = res.body as TestSession;
  const session: TestSession = {
    id,
    email,
    accessToken,
    refreshToken,
    auth: { Authorization: `Bearer ${accessToken}` },
  };
  return session;
}

export const sampleProduct = {
  name: 'Sample Phone',
  brand: 'Xiaomi',
  price: 5_000_000,
  stock: 20,
  specs: { screenSize: '6.7 inch', ram: '8 GB' },
};

/** Adds a product through the admin API and returns its id. */
export async function addProduct(
  { app }: TestContext,
  admin: TestSession,
  fields: Partial<CreateProductInput> = {},
): Promise<string> {
  const res = await request(app)
    .post(`${API}/admin/products`)
    .set(admin.auth)
    .send({ ...sampleProduct, ...fields });
  return (res.body as { id: string }).id;
}

export const delivery = {
  recipientName: 'Nguyễn An',
  phone: '0912345678',
  shippingAddress: { street: '12 Example Street', ward: 'Ward 1', district: 'District 1' },
};

/** Places an order; without a session it is a guest order. */
export function placeOrder({ app }: TestContext, body: object, session?: TestSession) {
  return request(app)
    .post(`${API}/orders`)
    .set(session?.auth ?? {})
    .send({ ...delivery, ...body });
}

// The smallest PNG there is: one pixel.
export const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
  'base64',
);

/** Gives a product its photo and returns the URL path. */
export async function addPhoto({ app }: TestContext, admin: TestSession, productId: string) {
  const { body } = await request(app)
    .put(`${API}/admin/products/${productId}/image`)
    .set(admin.auth)
    .attach('image', PNG, 'photo.png');
  return String(body.imageUrl);
}
