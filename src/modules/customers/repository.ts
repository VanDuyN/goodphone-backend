import { and, desc, eq, getTableColumns, isNotNull, isNull, or, sql, type SQL } from 'drizzle-orm';
import type { Queries } from '../../db/index.js';
import { orders, users } from '../../db/schema.js';
import { contains, countRows, perRow } from '../../db/sql.js';
import { offsetOf } from '../../lib/pagination.js';
import { toSearchText } from '../../lib/search.js';
import type { UserRow } from '../auth/index.js';
import type { ListCustomersQuery } from './schemas.js';

export interface CustomerRow extends UserRow {
  order_count: number;
  total_spent: number;
}

const isCustomer = eq(users.role, 'customer');

const orderCount = perRow<number>(
  sql`SELECT COUNT(*) FROM ${orders} WHERE ${orders.user_id} = ${users.id}`,
);
const totalSpent = perRow<number>(
  sql`SELECT COALESCE(SUM(${orders.total}), 0) FROM ${orders}
      WHERE ${orders.user_id} = ${users.id} AND ${orders.status} = 'completed'
        AND ${orders.payment_status} <> 'refunded'`,
);

const ORDER_BY: Record<ListCustomersQuery['sort'], SQL> = {
  newest: desc(users.created_at),
  top_spending: desc(totalSpent),
};

// The first name stands on both sides, so "An Nguyen" and "Nguyen An" both match.
const searchedName = sql`search_text(${users.first_name} || ' ' || ${users.last_name} || ' ' || ${users.first_name})`;

export class CustomerRepository {
  constructor(private readonly db: Queries) {}

  findById(id: string): CustomerRow | undefined {
    return this.withOrders()
      .where(and(isCustomer, eq(users.id, id)))
      .get();
  }

  list({ q, isBlocked, ...query }: ListCustomersQuery): { rows: CustomerRow[]; total: number } {
    const matches = q
      ? or(
          contains(searchedName, toSearchText(q)),
          contains(users.email, q),
          contains(users.phone, q),
        )
      : undefined;
    const blocked = isBlocked ? isNotNull(users.blocked_at) : isNull(users.blocked_at);
    const filter = and(isCustomer, matches, isBlocked === undefined ? undefined : blocked);
    const rows = this.withOrders()
      .where(filter)
      .orderBy(ORDER_BY[query.sort], users.id)
      .limit(query.limit)
      .offset(offsetOf(query))
      .all();
    return { rows, total: countRows(this.db, users, filter) };
  }

  private withOrders() {
    return this.db
      .select({ ...getTableColumns(users), order_count: orderCount, total_spent: totalSpent })
      .from(users);
  }
}
