import type { Db } from '../../db/index.js';
import { offsetOf } from '../../lib/pagination.js';
import { containsPattern, toSearchText } from '../../lib/search.js';
import { addDays, startOfDay } from '../../lib/vietnam-time.js';
import type { ListAllOrdersQuery, ListOrdersQuery } from './schemas.js';
import { STATUS_GROUPS, type Actor, type OrderStatus } from './status.js';

export interface OrderRow {
  id: string;
  code: string;
  user_id: string | null;
  status: OrderStatus;
  cancelled_by: Actor | null;
  cancel_reason: string | null;
  recipient_name: string;
  recipient_search: string;
  phone: string;
  street: string;
  ward: string;
  district: string;
  city: string;
  note: string;
  subtotal: number;
  shipping_fee: number;
  total: number;
  payment_method: 'cod' | 'mock_card';
  payment_status: 'unpaid' | 'paid' | 'refunded';
  payment_reference: string | null;
  /** What the app sent to recognise a repeated request, and a hash of that request. */
  request_key: string | null;
  request_hash: string | null;
  created_at: string;
  confirmed_at: string | null;
  shipped_at: string | null;
  delivered_at: string | null;
  completed_at: string | null;
  cancelled_at: string | null;
}

export interface OrderSummaryRow extends OrderRow {
  item_count: number;
  customer_email: string | null;
  customer_first_name: string | null;
  customer_last_name: string | null;
}

export interface OrderItemRow {
  order_id: string;
  product_id: string;
  position: number;
  name: string;
  image_url: string | null;
  unit_price: number;
  quantity: number;
}

const SELECT_ORDER = `
  SELECT orders.*,
         (SELECT SUM(quantity) FROM order_items WHERE order_id = orders.id) AS item_count,
         users.email AS customer_email, users.first_name AS customer_first_name,
         users.last_name AS customer_last_name
  FROM orders LEFT JOIN users ON users.id = orders.user_id`;

const ORDER_BY: Record<ListAllOrdersQuery['sort'], string> = {
  newest: 'orders.created_at DESC, orders.id',
  oldest: 'orders.created_at ASC, orders.id',
  highest_total: 'orders.total DESC, orders.id',
};

export interface OrderEventRow {
  status: OrderStatus;
  /** Null when it is not known, on orders older than the history. */
  actor: 'customer' | 'guest' | 'admin' | null;
  user_id: string | null;
  actor_name: string | null;
  created_at: string;
}

export class OrderRepository {
  constructor(private readonly db: Db) {}

  findById(id: string): OrderSummaryRow | undefined {
    return this.db
      .prepare<[string], OrderSummaryRow>(`${SELECT_ORDER} WHERE orders.id = ?`)
      .get(id);
  }

  findByCode(code: string): OrderSummaryRow | undefined {
    return this.db
      .prepare<[string], OrderSummaryRow>(`${SELECT_ORDER} WHERE orders.code = ?`)
      .get(code);
  }

  findByRequestKey(userId: string | undefined, key: string): OrderRow | undefined {
    return this.db
      .prepare<[string, string], OrderRow>(
        `SELECT * FROM orders WHERE COALESCE(user_id, '') = ? AND request_key = ?`,
      )
      .get(userId ?? '', key);
  }

  /** Orders that are still on their way to the customer. */
  countOpen(userId: string): number {
    const row = this.db
      .prepare<[string], { count: number }>(
        `SELECT COUNT(*) AS count FROM orders
         WHERE user_id = ? AND status NOT IN ('completed', 'cancelled')`,
      )
      .get(userId);
    return row?.count ?? 0;
  }

  /** Keeps what was sold and for how much, and forgets who bought it and where they live. */
  removePersonalData(userId: string) {
    this.db
      .prepare(
        `UPDATE orders SET user_id = NULL, request_key = NULL, request_hash = NULL,
           recipient_name = '', recipient_search = '', phone = '', street = '', ward = '',
           district = '', note = '',
           cancel_reason = CASE cancelled_by WHEN 'customer' THEN '' ELSE cancel_reason END
         WHERE user_id = ?`,
      )
      .run(userId);
  }

  addEvent(orderId: string, event: Omit<OrderEventRow, 'actor_name'>) {
    this.db
      .prepare(
        `INSERT INTO order_events (order_id, position, status, actor, user_id, created_at)
         SELECT @order_id, COUNT(*) + 1, @status, @actor, @user_id, @created_at
         FROM order_events WHERE order_id = @order_id`,
      )
      .run({ ...event, order_id: orderId });
  }

  events(orderId: string): OrderEventRow[] {
    return this.db
      .prepare<[string], OrderEventRow>(
        `SELECT status, actor, user_id, order_events.created_at,
                first_name || ' ' || last_name AS actor_name
         FROM order_events LEFT JOIN users ON users.id = user_id
         WHERE order_id = ? ORDER BY position`,
      )
      .all(orderId);
  }

  items(orderId: string): OrderItemRow[] {
    return this.db
      .prepare<[string], OrderItemRow>(
        'SELECT * FROM order_items WHERE order_id = ? ORDER BY position',
      )
      .all(orderId);
  }

  listOfUser(userId: string, query: ListOrdersQuery) {
    return this.list(query, ['orders.user_id = ?'], [userId]);
  }

  listAll(query: ListAllOrdersQuery) {
    const where: string[] = [];
    const params: string[] = [];
    if (query.q) {
      where.push(`(orders.code LIKE ? ESCAPE '\\' OR orders.recipient_search LIKE ? ESCAPE '\\'
                   OR orders.phone LIKE ? ESCAPE '\\')`);
      const pattern = containsPattern(query.q);
      params.push(pattern, containsPattern(toSearchText(query.q)), pattern);
    }
    if (query.customer === 'guest') where.push('orders.user_id IS NULL');
    else if (query.customer === 'registered') where.push('orders.user_id IS NOT NULL');
    else if (query.customer) {
      where.push('orders.user_id = ?');
      params.push(query.customer);
    }
    if (query.from) {
      where.push('orders.created_at >= ?');
      params.push(startOfDay(query.from));
    }
    if (query.to) {
      where.push('orders.created_at < ?');
      params.push(startOfDay(addDays(query.to, 1)));
    }
    return this.list(query, where, params, ORDER_BY[query.sort]);
  }

  insert(order: OrderRow, items: OrderItemRow[]) {
    this.db
      .prepare(
        `INSERT INTO orders (id, code, user_id, status, cancelled_by, cancel_reason,
           recipient_name, recipient_search, phone, street, ward, district, city, note,
           subtotal, shipping_fee, total, payment_method, payment_status, payment_reference,
           request_key, request_hash, created_at)
         VALUES (@id, @code, @user_id, @status, @cancelled_by, @cancel_reason,
           @recipient_name, @recipient_search, @phone, @street, @ward, @district, @city, @note,
           @subtotal, @shipping_fee, @total, @payment_method, @payment_status, @payment_reference,
           @request_key, @request_hash, @created_at)`,
      )
      .run(order);
    const insertItem = this.db.prepare(
      `INSERT INTO order_items (order_id, product_id, position, name, image_url, unit_price,
                                quantity)
       VALUES (@order_id, @product_id, @position, @name, @image_url, @unit_price, @quantity)`,
    );
    for (const item of items) insertItem.run(item);
  }

  /** Writes everything that can change after an order was placed. */
  updateProgress(order: OrderRow) {
    this.db
      .prepare(
        `UPDATE orders SET status = @status, cancelled_by = @cancelled_by,
           cancel_reason = @cancel_reason, payment_status = @payment_status,
           confirmed_at = @confirmed_at, shipped_at = @shipped_at, delivered_at = @delivered_at,
           completed_at = @completed_at, cancelled_at = @cancelled_at
         WHERE id = @id`,
      )
      .run(order);
  }

  private list(
    query: ListOrdersQuery,
    where: string[],
    params: string[],
    orderBy = ORDER_BY.newest,
  ) {
    const conditions = [...where];
    const values: (string | number)[] = [...params];
    if (query.status) {
      conditions.push('orders.status = ?');
      values.push(query.status);
    }
    if (query.group) {
      const statuses = STATUS_GROUPS[query.group];
      conditions.push(`orders.status IN (${statuses.map(() => '?').join(', ')})`);
      values.push(...statuses);
    }
    const filter = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const rows = this.db
      .prepare<(string | number)[], OrderSummaryRow>(
        `${SELECT_ORDER} ${filter} ORDER BY ${orderBy} LIMIT ? OFFSET ?`,
      )
      .all(...values, query.limit, offsetOf(query));
    const count = this.db
      .prepare<(string | number)[], { total: number }>(
        `SELECT COUNT(*) AS total FROM orders ${filter}`,
      )
      .get(...values);
    return { rows, total: count?.total ?? 0 };
  }
}
