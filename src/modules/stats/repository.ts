import { and, count, desc, eq, gte, lt, ne, sql } from 'drizzle-orm';
import type { Queries } from '../../db/index.js';
import { orderItems, orders, products } from '../../db/schema.js';
import type { OrderStatus } from '../orders/index.js';

export interface DaySales {
  day: string;
  orders: number;
  revenue: number;
}

export interface ProductSales {
  productId: string;
  name: string;
  quantity: number;
  amount: number;
}

const completedBetween = (since: string, before?: string) =>
  and(
    eq(orders.status, 'completed'),
    // What was sent back was not sold.
    ne(orders.payment_status, 'refunded'),
    gte(orders.completed_at, since),
    before ? lt(orders.completed_at, before) : undefined,
  );

export class StatsRepository {
  constructor(private readonly db: Queries) {}

  ordersByStatus(): { status: OrderStatus; count: number }[] {
    return this.db
      .select({ status: orders.status, count: count() })
      .from(orders)
      .groupBy(orders.status)
      .all();
  }

  /** Orders whose return is in this step. */
  countReturns(status: 'requested' | 'accepted'): number {
    const row = this.db
      .select({ count: count() })
      .from(orders)
      .where(eq(orders.return_status, status))
      .get();
    return row?.count ?? 0;
  }

  /** Completed orders in a span of time, per calendar day in Vietnam. Days without any are left out. */
  salesByDay(since: string, before?: string): DaySales[] {
    const day = sql<string>`date(${orders.completed_at}, '+7 hours')`;
    return this.db
      .select({ day, orders: count(), revenue: sql<number>`SUM(${orders.total})` })
      .from(orders)
      .where(completedBetween(since, before))
      .groupBy(day)
      .orderBy(day)
      .all();
  }

  /** What sold most, by its name of today. */
  topProducts(since: string, before: string, limit: number): ProductSales[] {
    const quantity = sql<number>`SUM(${orderItems.quantity})`;
    const amount = sql<number>`SUM(${orderItems.quantity} * ${orderItems.unit_price})`;
    return this.db
      .select({ productId: products.id, name: products.name, quantity, amount })
      .from(orders)
      .innerJoin(orderItems, eq(orderItems.order_id, orders.id))
      .innerJoin(products, eq(products.id, orderItems.product_id))
      .where(completedBetween(since, before))
      .groupBy(products.id)
      .orderBy(desc(quantity), desc(amount), products.id)
      .limit(limit)
      .all();
  }
}
