import { asc, eq, lte } from 'drizzle-orm';
import type { Queries } from '../../db/index.js';
import { mails } from '../../db/schema.js';

export type MailRow = typeof mails.$inferSelect;

export class MailRepository {
  constructor(private readonly db: Queries) {}

  insert(row: MailRow) {
    this.db.insert(mails).values(row).run();
  }

  /** The mail that has waited longest among those to be tried by `now`. */
  nextDue(now: string): MailRow | undefined {
    return this.db
      .select()
      .from(mails)
      .where(lte(mails.try_at, now))
      .orderBy(asc(mails.try_at), asc(mails.created_at))
      .limit(1)
      .get();
  }

  postpone(id: string, tries: number, tryAt: string) {
    this.db.update(mails).set({ tries, try_at: tryAt }).where(eq(mails.id, id)).run();
  }

  delete(id: string) {
    this.db.delete(mails).where(eq(mails.id, id)).run();
  }
}
