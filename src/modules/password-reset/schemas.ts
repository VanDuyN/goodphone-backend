import { z } from 'zod';
import { registerSchema } from '../auth/index.js';
import { codeSchema } from '../one-time-codes/index.js';

const { email, password } = registerSchema.shape;

export const requestResetSchema = z.object({ email });

export const confirmResetSchema = z.object({
  email,
  code: codeSchema,
  newPassword: password,
});

export type ResetConfirmation = z.infer<typeof confirmResetSchema>;
