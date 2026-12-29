import { z } from 'zod';

// Keep it in step with the Android app, which checks a form before it sends it.
const PHONE_PATTERN = /^(\+?84|0)(1[2689]|3[2-9]|5[25689]|7[06789]|8[0-9]|9[0-9])(\d{7})$/;

export const normalizePhone = (phone: string) => phone.replace(/^\+?84/, '0');

/** Accepts 0..., 84... and +84..., and always yields the 0... form. */
export const phoneSchema = z
  .string()
  .trim()
  .regex(PHONE_PATTERN, 'Must be a Vietnamese mobile number')
  .transform(normalizePhone);
