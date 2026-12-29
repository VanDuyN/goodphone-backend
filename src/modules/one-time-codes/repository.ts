import { and, eq, sql } from 'drizzle-orm';
import type { Queries } from '../../db/index.js';
import { oneTimeCodes } from '../../db/schema.js';

export type OneTimeCodeRow = typeof oneTimeCodes.$inferSelect;
export type Purpose = OneTimeCodeRow['purpose'];

const isFor = (userId: string, purpose: Purpose) =>
  and(eq(oneTimeCodes.user_id, userId), eq(oneTimeCodes.purpose, purpose));

export class OneTimeCodeRepository {
  constructor(private readonly db: Queries) {}

  find(userId: string, purpose: Purpose): OneTimeCodeRow | undefined {
    return this.db.select().from(oneTimeCodes).where(isFor(userId, purpose)).get();
  }

  /** Takes the place of an earlier code of the same account and purpose. */
  save(code: OneTimeCodeRow) {
    this.db
      .insert(oneTimeCodes)
      .values(code)
      .onConflictDoUpdate({ target: [oneTimeCodes.user_id, oneTimeCodes.purpose], set: code })
      .run();
  }

  countAttempt(userId: string, purpose: Purpose) {
    this.db
      .update(oneTimeCodes)
      .set({ attempts: sql`${oneTimeCodes.attempts} + 1` })
      .where(isFor(userId, purpose))
      .run();
  }

  delete(userId: string, purpose: Purpose) {
    this.db.delete(oneTimeCodes).where(isFor(userId, purpose)).run();
  }
}
