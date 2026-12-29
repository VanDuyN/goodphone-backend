import { z } from 'zod';
import { registerSchema } from '../auth/index.js';
import { codeSchema } from '../one-time-codes/index.js';

const { email, firstName, lastName, phone, password: newPassword } = registerSchema.shape;

export const updateProfileSchema = z
  .object({ firstName, lastName, phone })
  .partial()
  .refine((body) => Object.values(body).some((value) => value !== undefined), {
    message: 'Send at least one field to change',
  });

export const changePasswordSchema = z.object({
  currentPassword: z.string().min(1).max(200),
  newPassword,
});

export const requestEmailSchema = z.object({ email, password: z.string().min(1).max(200) });

export const confirmEmailSchema = z.object({ code: codeSchema });

export type EmailRequest = z.infer<typeof requestEmailSchema>;

export const deleteAccountSchema = z.object({ password: z.string().min(1).max(200) });
