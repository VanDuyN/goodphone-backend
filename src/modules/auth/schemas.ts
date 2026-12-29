import { z } from 'zod';
import { phoneSchema } from '../../lib/phone.js';

const nameSchema = z.string().trim().min(1).max(30);
const emailSchema = z.string().trim().toLowerCase().max(254).pipe(z.email());
const newPasswordSchema = z.string().min(8).max(50);
const tokenSchema = z.string().min(1).max(200);

export const registerSchema = z.object({
  email: emailSchema,
  password: newPasswordSchema,
  firstName: nameSchema,
  lastName: nameSchema,
  phone: phoneSchema,
});

export const loginSchema = z.object({
  email: emailSchema,
  password: z.string().min(1).max(200),
});

export const refreshSchema = z.object({ refreshToken: tokenSchema });

export type RegisterInput = z.infer<typeof registerSchema>;
export type LoginInput = z.infer<typeof loginSchema>;
/** What is left out or undefined stays as it is. */
export type ProfileChanges = {
  [Field in 'firstName' | 'lastName' | 'phone']?: string | undefined;
};
export interface PasswordChange {
  currentPassword: string;
  newPassword: string;
}

// What the module answers with.

export const ROLES = ['customer', 'admin'] as const;

export const userSchema = z
  .object({
    id: z.string(),
    email: z.string(),
    firstName: z.string(),
    lastName: z.string(),
    phone: z.string(),
    role: z.enum(ROLES),
    createdAt: z.iso.datetime(),
  })
  .meta({ id: 'User' });

export const sessionSchema = z
  .object({
    user: userSchema,
    accessToken: z.string(),
    refreshToken: z.string(),
    expiresIn: z.number().int().meta({ description: 'Life of the access token in seconds' }),
  })
  .meta({ id: 'Session' });

export type User = z.infer<typeof userSchema>;
export type Session = z.infer<typeof sessionSchema>;
