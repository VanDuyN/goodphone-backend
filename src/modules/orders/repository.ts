import {
  and,
  asc,
  desc,
  eq,
  getTableColumns,
  gte,
  inArray,
  isNotNull,
  isNull,
  lt,
  lte,
  ne,
  notInArray,
  or,
  sql,
  type SQL,
} from 'drizzle-orm';
import type { Queries } from '../../db/index.js';
import { orderEvents, orderItems, orders, users } from '../../db/schema.js';
import { contains, countRows, perRow } from '../../db/sql.js';
import { offsetOf } from '../../lib/pagination.js';
import { toSearchText } from '../../lib/search.js';
import { addDays, startOfDay } from '../../lib/vietnam-time.js';
import type { ListAllOrdersQuery, ListOrdersQuery } from './schemas.js';
import { STATUS_GROUPS } from './status.js';

export type OrderRow = typeof orders.$inferSelect;
export type OrderItemRow = typeof orderItems.$inferSelect;

export interface OrderSummaryRow extends OrderRow {
  item_count: number;
  customer_email: string | null;
  customer_first_name: string | null;
  customer_last_name: string | null;
}

export interface OrderEventRow extends Omit<
  typeof orderEvents.$inferSelect,
  'order_id' | 'position'
> {
  actor_name: string | null;
}

const ORDER_BY: Record<ListAllOrdersQuery['sort'], SQL> = {
  newest: desc(orders.created_at),
  oldest: asc(orders.created_at),
  highest_total: desc(orders.total),
};

function customerFilter(customer: ListAllOrdersQuery['customer']): SQL | undefined {
  if (!customer) return undefined;
  if (customer === 'guest') return isNull(orders.user_id);
  if (customer === 'registered') return isNotNull(orders.user_id);
  return eq(orders.user_id, customer);
}

export class OrderRepository {
  constructor(private readonly db: Queries) {}

  findById(id: string): OrderSummaryRow | undefined {
    return this.summaries().where(eq(orders.id, id)).get();
  }

  findByCode(code: string): OrderSummaryRow | undefined {
    return this.summaries().where(eq(orders.code, code)).get();
  }

  findByRequestKey(userId: string | undefined, key: string): OrderRow | undefined {
    // Written like the unique index on request keys, so that it can be used.
    const owner = sql`COALESCE(${orders.user_id}, '')`;
    return this.db
      .select()
      .from(orders)
      .where(and(eq(owner, userId ?? ''), eq(orders.request_key, key)))
      .get();
  }

  /** A cancelled order gave its code back. */
  hasUsedDiscount(userId: string, code: string): boolean {
    const used = this.db
      .select({ id: orders.id })
      .from(orders)
      .where(
        and(
          eq(orders.user_id, userId),
          eq(orders.discount_code, code),
          ne(orders.status, 'cancelled'),
        ),
      )
      .limit(1)
      .get();
    return used !== undefined;
  }

  /** Orders that are still on their way to the customer. */
  countOpen(userId: string): number {
    const open = or(
      notInArray(orders.status, ['completed', 'cancelled']),
      inArray(orders.return_status, ['requested', 'accepted']),
    );
    return countRows(this.db, orders, and(eq(orders.user_id, userId), open));
  }

  /** Keeps what was sold and for how much, and forgets who bought it and where they live. */
  removePersonalData(userId: string) {
    this.db
      .update(orders)
      .set({
        user_id: null,
        request_key: null,
        request_hash: null,
        recipient_name: '',
        recipient_search: '',
        phone: '',
        street: '',
        ward: '',
        district: '',
        note: '',
        return_reason: sql`CASE WHEN ${orders.return_reason} IS NOT NULL THEN '' END`,
        cancel_reason: sql`CASE ${orders.cancelled_by} WHEN 'customer' THEN '' ELSE ${orders.cancel_reason} END`,
      })
      .where(eq(orders.user_id, userId))
      .run();
  }

  addEvent(orderId: string, event: Omit<OrderEventRow, 'actor_name'>) {
    const position = sql`(SELECT COUNT(*) + 1 FROM ${orderEvents} WHERE ${orderEvents.order_id} = ${orderId})`;
    this.db
      .insert(orderEvents)
      .values({ ...event, order_id: orderId, position })
      .run();
  }

  events(orderId: string): OrderEventRow[] {
    return this.db
      .select({
        status: orderEvents.status,
        actor: orderEvents.actor,
        user_id: orderEvents.user_id,
        created_at: orderEvents.created_at,
        actor_name: sql<string | null>`${users.first_name} || ' ' || ${users.last_name}`,
      })
      .from(orderEvents)
      .leftJoin(users, eq(users.id, orderEvents.user_id))
      .where(eq(orderEvents.order_id, orderId))
      .orderBy(orderEvents.position)
      .all();
  }

  items(orderId: string): OrderItemRow[] {
    return this.db
      .select()
      .from(orderItems)
      .where(eq(orderItems.order_id, orderId))
      .orderBy(orderItems.position)
      .all();
  }

  deliveredUntil(latest: string): OrderRow[] {
    return this.db
      .select()
      .from(orders)
      .where(and(eq(orders.status, 'delivered'), lte(orders.delivered_at, latest)))
      .all();
  }

  listOfUser(userId: string, query: ListOrdersQuery) {
    return this.list(query, eq(orders.user_id, userId), ORDER_BY.newest);
  }

  listAll(query: ListAllOrdersQuery) {
    const { q, from, to } = query;
    const filter = and(
      q
        ? or(
            contains(orders.code, q),
            contains(orders.recipient_search, toSearchText(q)),
            contains(orders.phone, q),
          )
        : undefined,
      customerFilter(query.customer),
      query.returnStatus ? eq(orders.return_status, query.returnStatus) : undefined,
      from ? gte(orders.created_at, startOfDay(from)) : undefined,
      to ? lt(orders.created_at, startOfDay(addDays(to, 1))) : undefined,
    );
    return this.list(query, filter, ORDER_BY[query.sort]);
  }

  insert(order: OrderRow, items: OrderItemRow[]) {
    this.db.insert(orders).values(order).run();
    this.db.insert(orderItems).values(items).run();
  }

  /** Writes everything that can change after an order was placed. */
  updateProgress(order: OrderRow) {
    this.db
      .update(orders)
      .set({
        status: order.status,
        cancelled_by: order.cancelled_by,
        cancel_reason: order.cancel_reason,
        payment_status: order.payment_status,
        confirmed_at: order.confirmed_at,
        shipped_at: order.shipped_at,
        delivered_at: order.delivered_at,
        completed_at: order.completed_at,
        cancelled_at: order.cancelled_at,
      })
      .where(eq(orders.id, order.id))
      .run();
  }

  updateReturn(order: OrderRow) {
    this.db
      .update(orders)
      .set({
        return_status: order.return_status,
        return_reason: order.return_reason,
        return_answer: order.return_answer,
        return_requested_at: order.return_requested_at,
        return_decided_at: order.return_decided_at,
        refunded_at: order.refunded_at,
        payment_status: order.payment_status,
      })
      .where(eq(orders.id, order.id))
      .run();
  }

  updateDelivery(order: OrderRow) {
    this.db
      .update(orders)
      .set({
        recipient_name: order.recipient_name,
        recipient_search: order.recipient_search,
        phone: order.phone,
        street: order.street,
        ward: order.ward,
        district: order.district,
        city: order.city,
        note: order.note,
        delivery_changed_at: order.delivery_changed_at,
        delivery_changed_by: order.delivery_changed_by,
      })
      .where(eq(orders.id, order.id))
      .run();
  }

  /** Orders with the number of phones in them and who placed them. */
  private summaries() {
    return this.db
      .select({
        ...getTableColumns(orders),
        item_count: perRow<number>(
          sql`SELECT SUM(${orderItems.quantity}) FROM ${orderItems} WHERE ${orderItems.order_id} = ${orders.id}`,
        ),
        customer_email: users.email,
        customer_first_name: users.first_name,
        customer_last_name: users.last_name,
      })
      .from(orders)
      .leftJoin(users, eq(users.id, orders.user_id));
  }

  private list(query: ListOrdersQuery, where: SQL | undefined, order: SQL) {
    const filter = and(
      where,
      query.status ? eq(orders.status, query.status) : undefined,
      query.group ? inArray(orders.status, [...STATUS_GROUPS[query.group]]) : undefined,
    );
    const rows: OrderSummaryRow[] = this.summaries()
      .where(filter)
      .orderBy(order, orders.id)
      .limit(query.limit)
      .offset(offsetOf(query))
      .all();
    return { rows, total: countRows(this.db, orders, filter) };
  }
}
