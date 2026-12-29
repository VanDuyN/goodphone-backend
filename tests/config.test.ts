import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { loadConfig } from '../src/config.js';

const JWT_SECRET = 'test-secret-that-is-long-enough-for-hs256';

describe('config', () => {
  it('needs nothing but a secret', () => {
    expect(loadConfig({ JWT_SECRET })).toMatchObject({ port: 4000, shippingFee: 30_000 });
  });

  it.each([undefined, '', 'short', 'a'.repeat(64)])('refuses %s as a secret', (secret) => {
    const env = secret === undefined ? {} : { JWT_SECRET: secret };
    expect(() => loadConfig(env)).toThrow(/JWT_SECRET/);
  });

  it('takes an empty setting as one that is not there', () => {
    const empty = { SHIPPING_FEE: '', RETURN_DAYS: ' ', COMPLETE_ORDERS_AFTER_DAYS: '', PORT: '' };
    expect(loadConfig({ JWT_SECRET, ...empty })).toEqual(loadConfig({ JWT_SECRET }));
    expect(loadConfig({ JWT_SECRET, SHIPPING_FEE: '0' }).shippingFee).toBe(0);
  });

  it('names every wrong setting without repeating its value', () => {
    const start = () => loadConfig({ JWT_SECRET: 'my-weak-secret', PORT: '99999' });
    expect(start).toThrow(/PORT[\s\S]*JWT_SECRET/);
    expect(start).not.toThrow(/my-weak-secret/);
  });

  it.each([
    { SMTP_URL: 'https://mail.example.com', MAIL_FROM: 'shop@example.com' },
    { SMTP_URL: 'smtp://mail.example.com' },
  ])('refuses mail settings that cannot work: %o', (settings) => {
    expect(() => loadConfig({ JWT_SECRET, ...settings })).toThrow(/SMTP_URL|MAIL_FROM/);
  });

  it.each(['*', 'https://admin.example.com/', 'admin.example.com'])(
    'refuses %s as a CORS origin',
    (origins) => {
      expect(() => loadConfig({ JWT_SECRET, CORS_ORIGINS: origins })).toThrow(/CORS_ORIGINS/);
    },
  );

  it('can be set in full through compose.yaml', () => {
    const read = (name: string) => readFileSync(new URL(`../${name}`, import.meta.url), 'utf8');
    // The image itself decides these: see the Dockerfile.
    const fixed = ['PORT', 'NODE_ENV', 'DATABASE_PATH', 'UPLOAD_DIR'];
    const settings = [...read('.env.example').matchAll(/^([A-Z_]+)=/gm)]
      .map(([, name = '']) => name)
      .filter((name) => !name.startsWith('SEED_') && !fixed.includes(name));
    const compose = read('compose.yaml');
    expect(settings.filter((name) => !compose.includes(`${name}: \${${name}:`))).toEqual([]);
  });
});
