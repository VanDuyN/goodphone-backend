import { expect, it } from 'vitest';
import { addDays, dayOf, daySchema, startOfDay } from '../../src/lib/vietnam-time.js';

it('starts a day at 17:00 UTC of the day before', () => {
  expect(startOfDay('2026-01-01')).toBe('2025-12-31T17:00:00.000Z');
  expect(dayOf(new Date('2025-12-31T16:59:59.999Z'))).toBe('2025-12-31');
  expect(dayOf(new Date('2025-12-31T17:00:00.000Z'))).toBe('2026-01-01');
});

it('counts days across months and leap years', () => {
  expect(addDays('2028-02-28', 1)).toBe('2028-02-29');
  expect(addDays('2027-03-01', -1)).toBe('2027-02-28');
});

it('refuses days that do not exist', () => {
  expect(daySchema.safeParse('2027-02-29').success).toBe(false);
});

it('refuses years that the calculations cannot carry', () => {
  for (const day of ['0000-01-01', '1999-12-31', '2101-01-01', '9999-12-31']) {
    expect(daySchema.safeParse(day).success, day).toBe(false);
  }
  expect(daySchema.safeParse('2100-12-31').success).toBe(true);
});
