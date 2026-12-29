import type { Db } from '../../db/index.js';
import { offsetOf } from '../../lib/pagination.js';
import { containsPattern, toSearchText } from '../../lib/search.js';
import type { UserRow } from '../auth/repository.js';
import type { ListCustomersQuery } from './schemas.js';

export interface CustomerRow extends UserRow {
  order_count: number;
  total_spent: number;
}

const SELECT_CUSTOMER = `
  SELECT users.*,
         (SELECT COUNT(*) FROM orders WHERE user_id = users.id) AS order_count,
         (SELECT COALESCE(SUM(total), 0) FROM orders
          WHERE user_id = users.id AND status = 'completed') AS total_spent
  FROM users WHERE users.role = 'customer'`;

const ORDER_BY: Record<ListCustomersQuery['sort'], string> = {
  newest: 'users.created_at DESC, users.id',
  top_spending: 'total_spent DESC, users.id',
};

export class CustomerRepository {
  constructor(private readonly db: Db) {}

  findById(id: string): CustomerRow | undefined {
    return this.db.prepare<[string], CustomerRow>(`${SELECT_CUSTOMER} AND users.id = ?`).get(id);
  }

  list(query: ListCustomersQuery): { rows: CustomerRow[]; total: number } {
    // The first name stands on both sides, so "An Nguyen" and "Nguyen An" both match.
    const filter = query.q
      ? `AND (search_text(first_name || ' ' || last_name || ' ' || first_name) LIKE ? ESCAPE '\\'
              OR email LIKE ? ESCAPE '\\' OR phone LIKE ? ESCAPE '\\')`
      : '';
    const pattern = containsPattern(query.q ?? '');
    const params = query.q ? [containsPattern(toSearchText(query.q)), pattern, pattern] : [];
    const rows = this.db
      .prepare<(string | number)[], CustomerRow>(
        `${SELECT_CUSTOMER} ${filter} ORDER BY ${ORDER_BY[query.sort]} LIMIT ? OFFSET ?`,
      )
      .all(...params, query.limit, offsetOf(query));
    const count = this.db
      .prepare<string[], { total: number }>(
        `SELECT COUNT(*) AS total FROM users WHERE role = 'customer' ${filter}`,
      )
      .get(...params);
    return { rows, total: count?.total ?? 0 };
  }
}
