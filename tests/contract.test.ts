import { readFileSync } from 'node:fs';
import { Router } from 'express';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { ERROR_CODES } from '../src/lib/errors.js';
import { API, createTestApp, type TestContext } from './support/app.js';
import { signIn, type TestSession } from './support/factories.js';

const contract = readFileSync(new URL('../docs/API.md', import.meta.url), 'utf8');

interface DocumentedRoute {
  method: string;
  path: string;
  access: string;
}

const documented: DocumentedRoute[] = [
  ...contract.matchAll(/^\| `(GET|POST|PUT|PATCH|DELETE) (\S+)` \| ([\w ]+?) \|/gm),
].map(([, method = '', path = '', access = '']) => ({ method, path: API + path, access }));

interface Layer {
  route?: { path: string; methods: Record<string, boolean> };
  handle: { stack?: Layer[] };
}

let ctx: TestContext;
let customer: TestSession;
const mountPaths = new Map<unknown, string>();

/** Lists the routes the application really has, with the paths their routers were mounted on. */
function implementedRoutes(stack: Layer[], prefix = ''): string[] {
  return stack.flatMap(({ route, handle }) => {
    if (route) {
      const path = prefix + (route.path === '/' ? '' : route.path);
      // `_all` marks a guard shared by the methods of one path, which are listed on their own.
      const methods = Object.keys(route.methods).filter((method) => method !== '_all');
      return methods.map((method) => `${method.toUpperCase()} ${path}`);
    }
    return handle.stack
      ? implementedRoutes(handle.stack, prefix + (mountPaths.get(handle) ?? ''))
      : [];
  });
}

beforeAll(async () => {
  // Express does not keep the path a router was mounted on, so it is noted down here.
  const prototype = Router.prototype as unknown as { use: (...args: unknown[]) => unknown };
  const use = prototype.use;
  vi.spyOn(prototype, 'use').mockImplementation(function (this: unknown, ...args) {
    const [path, ...handlers] = args;
    if (typeof path === 'string') for (const handler of handlers) mountPaths.set(handler, path);
    return use.apply(this, args);
  });
  ctx = createTestApp();
  customer = await signIn(ctx);
});

afterAll(() => {
  vi.restoreAllMocks();
});

describe('docs/API.md', () => {
  it('lists exactly the routes that exist', () => {
    const { stack } = ctx.app.router as unknown as { stack: Layer[] };
    const expected = documented.map(({ method, path }) => `${method} ${path}`);
    expect(implementedRoutes(stack).sort()).toEqual(
      ['GET /health', 'GET /ready', 'GET /docs/openapi.json', ...expected].sort(),
    );
  });

  it('lists exactly the error codes that exist', () => {
    const rows = [...contract.matchAll(/^\| (\d{3}) \| (.+) \|$/gm)].map(
      ([, status, codes = '']) => [
        status,
        [...codes.matchAll(/`([A-Z_]+)`/g)].map(([, code]) => code).sort(),
      ],
    );
    const codes = Object.entries(ERROR_CODES).map(([status, list]) => [status, [...list].sort()]);
    expect(rows).toEqual(codes);
  });

  // One test per route, so that a missing guard is named in the output.
  it.each(documented)('$method $path is open to: $access', async ({ method, path, access }) => {
    const url = path.replace(/:\w+/g, 'none');
    const call = () => request(ctx.app)[method.toLowerCase() as 'get'](url);

    const visitor = await call();
    expect(visitor.body.error?.code).not.toBe('ROUTE_NOT_FOUND');
    const needsAccount = access === 'user' || access === 'admin';
    expect(visitor.body.error?.code === 'UNAUTHORIZED').toBe(needsAccount);
    if (access === 'admin') expect((await call().set(customer.auth)).status).toBe(403);
  });
});
