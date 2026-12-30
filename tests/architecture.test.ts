import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

/*
 * The rules of docs/ARCHITECTURE.md that need more than one file at a time. ESLint checks the rest.
 */
const root = new URL('../src/modules/', import.meta.url);
const modules = readdirSync(root);
const read = (path: string) => readFileSync(new URL(path, root), 'utf8');

const importsOf = (module: string) =>
  readdirSync(new URL(module, root)).flatMap((file) =>
    [...read(`${module}/${file}`).matchAll(/from '\.\.\/([a-z-]+)\/index\.js'/g)].map(
      ([, name]) => name ?? '',
    ),
  );

/** The module that writes each table. */
const owners: Record<string, string> = {
  addresses: 'addresses',
  cartItems: 'cart',
  chatMessages: 'chat',
  chats: 'chat',
  discounts: 'discounts',
  favourites: 'favourites',
  productEvents: 'products',
  productPhotos: 'products',
  mails: 'mail-queue',
  oneTimeCodes: 'one-time-codes',
  orderEvents: 'orders',
  orderItems: 'orders',
  orders: 'orders',
  products: 'products',
  refreshTokens: 'auth',
  reviews: 'reviews',
  stockAlerts: 'stock-alerts',
  users: 'auth',
};

/** Used by other modules only. */
const internal = ['mail-queue', 'one-time-codes'];

describe('modules', () => {
  it('all have a service, and routes unless only other modules use them', () => {
    const has = (name: string, file: string) => existsSync(new URL(`${name}/${file}`, root));
    const incomplete = modules.filter(
      (name) => !has(name, 'service.ts') || (!has(name, 'routes.ts') && !internal.includes(name)),
    );
    expect(incomplete).toEqual([]);
  });

  it('do not depend on each other in a circle', () => {
    const visit = (name: string, path: string[]): string[] => {
      if (path.includes(name)) return [[...path, name].join(' → ')];
      return importsOf(name).flatMap((next) => visit(next, [...path, name]));
    };
    expect(modules.flatMap((name) => visit(name, []))).toEqual([]);
  });

  it('keep their repository to themselves', () => {
    const leaking = modules.filter(
      (name) =>
        existsSync(new URL(`${name}/index.ts`, root)) &&
        /Repository\b/.test(read(`${name}/index.ts`)),
    );
    expect(leaking).toEqual([]);
  });

  it('write only to their own tables', () => {
    const foreign = modules
      .filter((name) => existsSync(new URL(`${name}/repository.ts`, root)))
      .flatMap((name) =>
        [...read(`${name}/repository.ts`).matchAll(/\.(?:insert|update|delete)\(([A-Za-z]+)\)/g)]
          .map(([, table]) => table ?? '')
          .filter((table) => owners[table] !== name)
          .map((table) => `${name} writes ${table}`),
      );
    expect(foreign).toEqual([]);
  });

  it('are drawn in the documentation as they are', () => {
    const page = readFileSync(new URL('../docs/ARCHITECTURE.md', import.meta.url), 'utf8');
    const drawn = [...page.matchAll(/^ {2}([a-z-]+) --> ([a-z-]+)$/gm)].map(([line]) =>
      line.trim(),
    );
    const real = modules.flatMap((name) => importsOf(name).map((used) => `${name} --> ${used}`));
    expect(drawn.sort()).toEqual([...new Set(real)].sort());
  });
});
