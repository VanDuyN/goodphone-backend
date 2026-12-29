import { expect, it } from 'vitest';
import { phoneSchema } from '../../src/lib/phone.js';

it.each(['0912345678', '84912345678', '+84912345678', ' 0912345678 '])('reads %s', (phone) => {
  expect(phoneSchema.parse(phone)).toBe('0912345678');
});

it.each(['', '091234567', '09123456789', '0212345678', '+1912345678', '0912 345 678'])(
  'refuses "%s"',
  (phone) => {
    expect(phoneSchema.safeParse(phone).success).toBe(false);
  },
);

it.each([
  '032',
  '039',
  '052',
  '055',
  '056',
  '058',
  '059',
  '070',
  '079',
  '086',
  '087',
  '092',
  '099',
])('knows the prefix %s', (prefix) => {
  expect(phoneSchema.parse(`${prefix}1234567`)).toBe(`${prefix}1234567`);
});
