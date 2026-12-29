import type { Db } from '../../db/index.js';
import type { OrderStatus } from '../orders/status.js';

export interface DaySales {
  day: string;
  orders: number;
  revenue: number;
}

export class StatsRepository {
  constructor(private readonly db: Db) {}

  ordersByStatus(): { status: OrderStatus; count: number }[] {
    return this.db
      .prepare<[], { status: OrderStatus; count: number }>(
        'SELECT status, COUNT(*) AS count FROM orders GROUP BY status',
      )
      .all();
  }

  /** Completed orders from a moment on, per calendar day in Vietnam. Days without any are left out. */
  salesByDay(since: string): DaySales[] {
    return this.db
      .prepare<[string], DaySales>(
        `SELECT date(completed_at, '+7 hours') AS day, COUNT(*) AS orders, SUM(total) AS revenue
         FROM orders WHERE status = 'completed' AND completed_at >= ?
         GROUP BY day ORDER BY day`,
      )
      .all(since);
  }
}
