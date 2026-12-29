import { expect, it } from 'vitest';
import { hashPassword, verifyPassword } from '../../src/lib/password.js';

const cheap = { N: 2, r: 1, p: 1 };

it('checks a password against its hash, whatever cost was used', async () => {
  const hash = await hashPassword('đúng rồi', cheap);
  expect(hash).toMatch(/^scrypt\$2\$1\$1\$/);
  expect(await verifyPassword('đúng rồi', hash)).toBe(true);
  // A phone may send accents as separate marks.
  expect(await verifyPassword('đúng rồi'.normalize('NFD'), hash)).toBe(true);
  expect(await verifyPassword('sai rồi', hash)).toBe(false);
});

it('salts every hash', async () => {
  expect(await hashPassword('same', cheap)).not.toBe(await hashPassword('same', cheap));
});

it('never accepts a hash it cannot read', async () => {
  expect(await verifyPassword('', '')).toBe(false);
  expect(await verifyPassword('x', 'bcrypt$2$1$1$salt$key')).toBe(false);
});
