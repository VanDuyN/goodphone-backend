import { z } from 'zod';
import { registerSchema } from '../auth/index.js';

const { email, password } = registerSchema.shape;

export const requestResetSchema = z.object({ email });

export const confirmResetSchema = z.object({
  email,
  code: z
    .string()
    .trim()
    .regex(/^\d{8}$/, 'Expected 8 digits'),
  newPassword: password,
});

export type ResetConfirmation = z.infer<typeof confirmResetSchema>;
