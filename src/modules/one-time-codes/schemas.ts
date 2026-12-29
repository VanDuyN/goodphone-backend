import { z } from 'zod';

export const codeSchema = z
  .string()
  .trim()
  .regex(/^\d{8}$/, 'Expected 8 digits');
