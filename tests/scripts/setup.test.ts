import { expect, it } from 'vitest';
import { withSecret } from '../../scripts/setup/env-file.js';

it('fills in an empty secret and leaves the rest alone', () => {
  const [first, second] = [withSecret('PORT=1\nJWT_SECRET=\nA=b\n'), withSecret('JWT_SECRET=\n')];
  expect(first).toMatch(/^PORT=1\nJWT_SECRET=[0-9a-f]{96}\nA=b\n$/);
  expect(first).not.toContain(second.trim());
});

it('adds a missing line and never replaces a secret', () => {
  expect(withSecret('PORT=1')).toMatch(/^PORT=1\nJWT_SECRET=[0-9a-f]{96}\n$/);
  expect(withSecret('JWT_SECRET=mine\n')).toBe('JWT_SECRET=mine\n');
});
