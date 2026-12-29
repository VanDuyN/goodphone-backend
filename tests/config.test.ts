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

  it('names every wrong setting without repeating its value', () => {
    const start = () => loadConfig({ JWT_SECRET: 'my-weak-secret', PORT: '99999' });
    expect(start).toThrow(/PORT[\s\S]*JWT_SECRET/);
    expect(start).not.toThrow(/my-weak-secret/);
  });

  it.each(['*', 'https://admin.example.com/', 'admin.example.com'])(
    'refuses %s as a CORS origin',
    (origins) => {
      expect(() => loadConfig({ JWT_SECRET, CORS_ORIGINS: origins })).toThrow(/CORS_ORIGINS/);
    },
  );
});
