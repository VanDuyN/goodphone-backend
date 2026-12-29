import { z } from 'zod';
import { registerSchema, type AuthService } from '../modules/auth/index.js';

const schema = z.object({
  ADMIN_EMAIL: registerSchema.shape.email,
  ADMIN_PASSWORD: registerSchema.shape.password,
  ADMIN_FIRST_NAME: registerSchema.shape.firstName.default('Shop'),
  ADMIN_LAST_NAME: registerSchema.shape.lastName.default('Admin'),
  ADMIN_PHONE: registerSchema.shape.phone,
});

/**
 * Registration only makes customers, so the first admin is created here, by whoever can reach
 * the database. An existing account is never promoted or given a new password.
 */
export async function createAdmin(auth: AuthService, env: NodeJS.ProcessEnv): Promise<string> {
  const parsed = schema.safeParse(env);
  if (!parsed.success) {
    throw new Error(
      parsed.error.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`).join('\n'),
    );
  }
  const input = parsed.data;
  const created = await auth.createAccount(
    {
      email: input.ADMIN_EMAIL,
      password: input.ADMIN_PASSWORD,
      firstName: input.ADMIN_FIRST_NAME,
      lastName: input.ADMIN_LAST_NAME,
      phone: input.ADMIN_PHONE,
    },
    'admin',
  );
  if (!created) throw new Error(`${input.ADMIN_EMAIL} is already registered; nothing was changed`);
  return input.ADMIN_EMAIL;
}
