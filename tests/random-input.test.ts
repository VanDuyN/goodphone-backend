import request from 'supertest';
import { expect, it } from 'vitest';
import { z } from 'zod';
import { documentedRoutes, type DocumentedRoute } from '../src/openapi.js';
import { API, createTestApp } from './support/app.js';
import { addProduct, delivery, placeOrder, signIn } from './support/factories.js';
import { randomFrom, type Random } from './support/random.js';

const ROUNDS = 10;
/** So many requests take their time on a busy machine. */
const TIME_LIMIT_MS = 300_000;

/** What clients should not send. */
const RUBBISH = [
  null,
  '',
  ' ',
  0,
  -1,
  1.5,
  1e21,
  Number.MAX_SAFE_INTEGER,
  '9'.repeat(400),
  true,
  [],
  [null],
  {},
  { $gt: '' },
  '%',
  '_',
  "' OR 1=1 --",
  'a\u0000b',
  '\ud800',
  '📱'.repeat(50),
  '\u202eabc',
  'x'.repeat(5000),
  '2026-02-31',
  '0000-01-01',
  '-271821-04-20',
  '__proto__',
  'constructor',
];

interface JsonSchema {
  type?: string;
  enum?: unknown[];
  const?: unknown;
  anyOf?: JsonSchema[];
  oneOf?: JsonSchema[];
  properties?: Record<string, JsonSchema>;
  items?: JsonSchema;
  minimum?: number;
  maximum?: number;
  minLength?: number;
}

/** A value of the right shape, with rubbish in one place out of `rarity`. */
function valueFor(
  schema: JsonSchema,
  name: string,
  known: Record<string, unknown[]>,
  random: Random,
  rarity: number,
): unknown {
  const { below, pick } = random;
  const inside = (part: JsonSchema, as = name) => valueFor(part, as, known, random, rarity);
  if (below(rarity) === 0) return pick(RUBBISH);
  const choices = schema.anyOf ?? schema.oneOf;
  if (choices) return inside(pick(choices));
  if (schema.const !== undefined) return schema.const;
  if (schema.enum) return pick(schema.enum);
  if (schema.type === 'object') {
    const fields = Object.entries(schema.properties ?? {}).filter(() => below(6) > 0);
    return Object.fromEntries(fields.map(([key, part]) => [key, inside(part, key)]));
  }
  if (schema.type === 'array') {
    return Array.from({ length: 1 + below(3) }, () => inside(schema.items ?? {}));
  }
  const usual = known[name];
  if (usual) return pick(usual);
  if (schema.type === 'boolean') return below(2) === 0;
  if (schema.type === 'integer' || schema.type === 'number') {
    const lowest = Math.max(schema.minimum ?? 0, 0);
    return lowest + below(Math.min((schema.maximum ?? 1000) - lowest, 1000) + 1);
  }
  return 'Trần Văn Ổi'.padEnd(schema.minLength ?? 0, '.');
}

const inputShape = (schema: z.ZodType) =>
  z.toJSONSchema(schema, { io: 'input', unrepresentable: 'any' }) as JsonSchema;

it.each([1, 2])(
  'nothing a client sends breaks the server (seed %i)',
  { timeout: TIME_LIMIT_MS },
  async (seed) => {
    const random = randomFrom(seed);
    const { below, pick } = random;
    // Behind a proxy, so that every request can come from another address and none is slowed down.
    const ctx = createTestApp({ TRUST_PROXY: '1' });
    const admin = await signIn(ctx, 'admin');
    const customer = await signIn(ctx);
    const products = [await addProduct(ctx, admin), await addProduct(ctx, admin)];
    const items = [{ productId: products[0], quantity: 1 }];
    const order = (await placeOrder(ctx, { items }, customer)).body as { id: string; code: string };

    const known: Record<string, unknown[]> = {
      ...Object.fromEntries(Object.entries(delivery).map(([key, value]) => [key, [value]])),
      productId: products,
      cartProductIds: products,
      code: [order.code, 'TET2027'],
      phone: ['0901234567'],
      email: [customer.email, 'new@example.com'],
      from: ['2026-12-01', 'pending'],
      to: ['2026-12-31'],
      startsOn: ['2026-12-01', null],
      endsOn: ['2026-12-31', null],
    };
    const ids = [...products, order.id, order.code, 'TET2027', '%00', '%F0%9F%93%B1', 'a%2Fb', "'"];

    const url = ({ path, query }: DocumentedRoute) => {
      const filled = path.replace(/:\w+/g, () => pick(ids));
      if (!query) return API + filled;
      const values = valueFor(inputShape(query), '', known, random, 6);
      const search = Object.entries(Object(values) as object).map(
        ([key, value]) =>
          `${encodeURIComponent(key)}=${encodeURIComponent(String(value).replace(/\p{Surrogate}/gu, '?'))}`,
      );
      return `${API}${filled}?${search.join('&')}`;
    };

    // Closing the account or changing its password would leave the rest without a customer, and an
    // event stream has no end to wait for.
    const routes = documentedRoutes.filter(
      ({ path, stream }) => !stream && !/^\/me\/(delete|password)$/.test(path),
    );
    const statuses = new Set<number>();
    for (let round = 0; round < ROUNDS; round++) {
      for (const route of routes) {
        const address = `10.${below(256)}.${below(256)}.${below(256)}`;
        const call = request(ctx.app)[route.method](url(route)).set('X-Forwarded-For', address);
        if (route.access !== 'public') void call.set(pick([admin, customer]).auth);
        if (route.body) {
          const body = valueFor(inputShape(route.body), '', known, random, 12);
          void call.set('Content-Type', 'application/json').send(JSON.stringify(body));
        }
        const { status, body } = await call;
        statuses.add(status);
        if (status >= 500) expect.fail(`${route.id} answered ${status} to ${JSON.stringify(body)}`);
      }
    }
    // Otherwise it all stopped at the same check.
    expect([...statuses]).toEqual(expect.arrayContaining([200, 201, 204, 400, 403, 404, 409]));
  },
);
