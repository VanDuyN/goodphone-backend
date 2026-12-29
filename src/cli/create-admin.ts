import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import type { Db } from '../db/index.js';
import { hashPassword } from '../lib/password.js';
import { UserRepository } from '../modules/auth/repository.js';
import { registerSchema } from '../modules/auth/schemas.js';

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
export async function createAdmin(db: Db, env: NodeJS.ProcessEnv): Promise<string> {
  const parsed = schema.safeParse(env);
  if (!parsed.success) {
    throw new Error(
      parsed.error.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`).join('\n'),
    );
  }
  const input = parsed.data;
  const now = new Date().toISOString();
  const created = new UserRepository(db).insert({
    id: randomUUID(),
    email: input.ADMIN_EMAIL,
    password_hash: await hashPassword(input.ADMIN_PASSWORD),
    first_name: input.ADMIN_FIRST_NAME,
    last_name: input.ADMIN_LAST_NAME,
    phone: input.ADMIN_PHONE,
    role: 'admin',
    token_version: 0,
    created_at: now,
    updated_at: now,
  });
  if (!created) throw new Error(`${input.ADMIN_EMAIL} is already registered; nothing was changed`);
  return input.ADMIN_EMAIL;
}
