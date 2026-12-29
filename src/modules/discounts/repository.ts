import { desc, eq, sql } from 'drizzle-orm';
import type { Queries } from '../../db/index.js';
import { discounts } from '../../db/schema.js';
import { countRows } from '../../db/sql.js';
import { offsetOf } from '../../lib/pagination.js';
import type { ListDiscountsQuery } from './schemas.js';

export type DiscountRow = typeof discounts.$inferSelect;

export class DiscountRepository {
  constructor(private readonly db: Queries) {}

  find(code: string): DiscountRow | undefined {
    return this.db.select().from(discounts).where(eq(discounts.code, code)).get();
  }

  list(query: ListDiscountsQuery): { rows: DiscountRow[]; total: number } {
    const filter =
      query.isActive === undefined ? undefined : eq(discounts.is_active, query.isActive);
    const rows = this.db
      .select()
      .from(discounts)
      .where(filter)
      .orderBy(desc(discounts.created_at), discounts.code)
      .limit(query.limit)
      .offset(offsetOf(query))
      .all();
    return { rows, total: countRows(this.db, discounts, filter) };
  }

  insert(row: DiscountRow) {
    this.db.insert(discounts).values(row).run();
  }

  updateLimits(row: DiscountRow) {
    const { max_amount, min_subtotal, starts_on, ends_on, max_uses, once_per_customer, is_active } =
      row;
    this.db
      .update(discounts)
      .set({ max_amount, min_subtotal, starts_on, ends_on, max_uses, once_per_customer, is_active })
      .where(eq(discounts.code, row.code))
      .run();
  }

  addUses(code: string, change: 1 | -1) {
    this.db
      .update(discounts)
      .set({ times_used: sql`${discounts.times_used} + ${change}` })
      .where(eq(discounts.code, code))
      .run();
  }
}
