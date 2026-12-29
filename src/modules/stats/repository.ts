import { and, count, eq, gte, sql } from 'drizzle-orm';
import type { Queries } from '../../db/index.js';
import { orders } from '../../db/schema.js';
import type { OrderStatus } from '../orders/index.js';

export interface DaySales {
  day: string;
  orders: number;
  revenue: number;
}

export class StatsRepository {
  constructor(private readonly db: Queries) {}

  ordersByStatus(): { status: OrderStatus; count: number }[] {
    return this.db
      .select({ status: orders.status, count: count() })
      .from(orders)
      .groupBy(orders.status)
      .all();
  }

  /** Completed orders from a moment on, per calendar day in Vietnam. Days without any are left out. */
  salesByDay(since: string): DaySales[] {
    const day = sql<string>`date(${orders.completed_at}, '+7 hours')`;
    return this.db
      .select({ day, orders: count(), revenue: sql<number>`SUM(${orders.total})` })
      .from(orders)
      .where(and(eq(orders.status, 'completed'), gte(orders.completed_at, since)))
      .groupBy(day)
      .orderBy(day)
      .all();
  }
}
