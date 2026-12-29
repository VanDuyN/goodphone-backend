import { z } from 'zod';
import { registerSchema } from '../auth/index.js';

const { firstName, lastName, phone, password: newPassword } = registerSchema.shape;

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

export const deleteAccountSchema = z.object({ password: z.string().min(1).max(200) });
