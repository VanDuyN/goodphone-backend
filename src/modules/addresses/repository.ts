import { and, desc, eq, sql } from 'drizzle-orm';
import type { Queries } from '../../db/index.js';
import { addresses } from '../../db/schema.js';

export type AddressRow = typeof addresses.$inferSelect;

export class AddressRepository {
  constructor(private readonly db: Queries) {}

  /** The default first, then the most recent. */
  list(userId: string): AddressRow[] {
    return this.db
      .select()
      .from(addresses)
      .where(eq(addresses.user_id, userId))
      .orderBy(desc(addresses.is_default), desc(addresses.created_at), sql`rowid DESC`)
      .all();
  }

  find(userId: string, id: string): AddressRow | undefined {
    return this.db
      .select()
      .from(addresses)
      .where(and(eq(addresses.id, id), eq(addresses.user_id, userId)))
      .get();
  }

  insert(row: AddressRow) {
    this.db.insert(addresses).values(row).run();
  }

  update({ id, label, street, ward, district, city, is_default }: AddressRow) {
    this.db
      .update(addresses)
      .set({ label, street, ward, district, city, is_default })
      .where(eq(addresses.id, id))
      .run();
  }

  delete(id: string) {
    this.db.delete(addresses).where(eq(addresses.id, id)).run();
  }

  clearDefault(userId: string) {
    this.db.update(addresses).set({ is_default: 0 }).where(eq(addresses.user_id, userId)).run();
  }
}
