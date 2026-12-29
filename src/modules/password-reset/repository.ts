import { eq, sql } from 'drizzle-orm';
import type { Queries } from '../../db/index.js';
import { passwordResets } from '../../db/schema.js';

export type PasswordResetRow = typeof passwordResets.$inferSelect;

export class PasswordResetRepository {
  constructor(private readonly db: Queries) {}

  find(userId: string): PasswordResetRow | undefined {
    return this.db.select().from(passwordResets).where(eq(passwordResets.user_id, userId)).get();
  }

  /** Takes the place of an earlier code of the same account. */
  save(reset: PasswordResetRow) {
    this.db
      .insert(passwordResets)
      .values(reset)
      .onConflictDoUpdate({ target: passwordResets.user_id, set: reset })
      .run();
  }

  countAttempt(userId: string) {
    this.db
      .update(passwordResets)
      .set({ attempts: sql`${passwordResets.attempts} + 1` })
      .where(eq(passwordResets.user_id, userId))
      .run();
  }

  delete(userId: string) {
    this.db.delete(passwordResets).where(eq(passwordResets.user_id, userId)).run();
  }
}
