import { describe, expect, it } from 'vitest';
import { loadConfig } from '../src/config.js';

describe('config', () => {
  it('refuses to start in production without a proper JWT secret', () => {
    expect(() => loadConfig({ NODE_ENV: 'production' })).toThrow(/JWT_SECRET/);
    expect(() => loadConfig({ NODE_ENV: 'production', JWT_SECRET: 'short' })).toThrow(/JWT_SECRET/);
  });

  it.each(['*', 'https://admin.example.com/', 'admin.example.com'])(
    'refuses %s as a CORS origin',
    (origins) => {
      expect(() => loadConfig({ CORS_ORIGINS: origins })).toThrow();
    },
  );
});
