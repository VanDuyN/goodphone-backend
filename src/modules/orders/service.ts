import type { Transact } from '../../db/index.js';
import { conflict, notFound } from '../../lib/errors.js';
import { toPage } from '../../lib/pagination.js';
import { toSearchText } from '../../lib/search.js';
import type { UserRow } from '../auth/index.js';
import type { DiscountService } from '../discounts/index.js';
import type { ProductService } from '../products/index.js';
import { toOrderCsv } from './export.js';
import { toAdminFields, toOrder, toOrderSummary } from './presenter.js';
import { canRequestReturn, returnActions } from './return-rules.js';
import type {
  OrderEventRow,
  OrderItemRow,
  OrderRepository,
  OrderRow,
  OrderSummaryRow,
} from './repository.js';
import type {
  ExportOrdersQuery,
  ListAllOrdersQuery,
  ListOrdersQuery,
  CancelByLookupInput,
  ChangeDeliveryInput,
  LookupOrderInput,
  AdminOrder,
} from './schemas.js';
import {
  adminActions,
  canCancel,
  canChangeDelivery,
  canConfirmReceived,
  customerActions,
  guestActions,
  type OrderAction,
  nextStatus,
  type Actor,
  type OrderStatus,
} from './status.js';

// The server answers nobody else while it writes the file, so the file has to stay small.
const MAX_EXPORTED = 5000;

const DAY_MS = 86_400_000;

const invalidChange = (status: OrderStatus) =>
  conflict('INVALID_STATUS_CHANGE', `Not possible while the order is ${status}`);

const adminActionsFor = (row: OrderRow) => [
  ...adminActions(row.status),
  ...returnActions(row.return_status),
];

export class OrderService {
  constructor(
    private readonly orders: OrderRepository,
    private readonly products: ProductService,
    private readonly discounts: DiscountService,
    private readonly transact: Transact,
    /** How long after the delivery a customer may ask to send an order back. */
    private readonly returnDays: number,
    /** Called after an order was placed, moved on or cancelled, in the transaction that saves it. */
    private readonly onChange: (order: OrderRow) => void,
  ) {}

  /** Saves a new order. Has to run in the transaction that takes the stock. */
  place(row: OrderRow, items: OrderItemRow[], user: UserRow | undefined) {
    this.orders.insert(row, items);
    this.record(row, user ? 'customer' : 'guest', user, row.created_at);
  }

  getForGuest(id: string) {
    return this.viewWithoutAccount(this.require(id));
  }

  listForCustomer(user: UserRow, query: ListOrdersQuery) {
    const { rows, total } = this.orders.listOfUser(user.id, query);
    return toPage(
      rows.map((row) => toOrderSummary(row, this.customerActions(row))),
      total,
      query,
    );
  }

  getForCustomer(user: UserRow, id: string) {
    const row = this.requireOwn(user, id);
    return this.view(row, this.customerActions(row));
  }

  lookup(input: LookupOrderInput) {
    return this.viewWithoutAccount(this.requireByCode(input));
  }

  /** For guests only: whoever has an account signs in, which proves more than a phone number. */
  cancelByLookup({ reason, ...input }: CancelByLookupInput) {
    this.transact(() => {
      const row = this.requireByCode(input);
      if (row.user_id !== null) throw notFound('Order');
      this.cancel(row, undefined, 'customer', reason);
    });
    return this.lookup(input);
  }

  cancelAsCustomer(user: UserRow, id: string, reason: string) {
    this.transact(() => {
      this.cancel(this.requireOwn(user, id), user, 'customer', reason);
    });
    return this.getForCustomer(user, id);
  }

  changeDeliveryAsCustomer(user: UserRow, id: string, input: ChangeDeliveryInput) {
    this.transact(() => {
      this.changeDelivery(this.requireOwn(user, id), 'customer', input);
    });
    return this.getForCustomer(user, id);
  }

  confirmReceived(user: UserRow, id: string) {
    this.transact(() => {
      const row = this.requireOwn(user, id);
      if (!canConfirmReceived(row.status)) throw invalidChange(row.status);
      this.moveTo(row, 'completed', user, 'customer');
    });
    return this.getForCustomer(user, id);
  }

  listForAdmin(query: ListAllOrdersQuery) {
    const { rows, total } = this.orders.listAll(query);
    return toPage(
      rows.map((row) => ({
        ...toOrderSummary(row, adminActionsFor(row)),
        ...toAdminFields(row),
      })),
      total,
      query,
    );
  }

  exportForAdmin(query: ExportOrdersQuery): string {
    const { rows, total } = this.orders.listAll({ ...query, page: 1, limit: MAX_EXPORTED });
    if (total > MAX_EXPORTED) {
      throw conflict(
        'EXPORT_TOO_LARGE',
        `${total} orders match and a file holds ${MAX_EXPORTED}; choose fewer days`,
      );
    }
    return toOrderCsv(rows.map((order) => ({ order, items: this.orders.items(order.id) })));
  }

  getForAdmin(id: string): AdminOrder {
    const row = this.require(id);
    return {
      ...this.view(row, adminActionsFor(row)),
      ...toAdminFields(row),
      deliveryChange:
        row.delivery_changed_at && row.delivery_changed_by
          ? { at: row.delivery_changed_at, by: row.delivery_changed_by }
          : null,
      history: this.orders.events(id).map((event) => ({
        status: event.status,
        at: event.created_at,
        by: event.actor,
        name: event.actor_name,
      })),
    };
  }

  /** `from` is what the admin saw, so a second tap cannot skip a step. */
  advance(admin: UserRow, id: string, from: OrderStatus) {
    this.transact(() => {
      const row = this.require(id);
      const next = nextStatus(row.status, row.user_id === null);
      if (row.status !== from || !next) throw invalidChange(row.status);
      this.moveTo(row, next, admin, 'admin');
    });
    return this.getForAdmin(id);
  }

  /**
   * Completes what was delivered at least `days` days ago, for customers who never confirm.
   * Returns how many orders that were.
   */
  completeDelivered(days: number, now = new Date()): number {
    const latest = new Date(now.getTime() - days * DAY_MS).toISOString();
    return this.transact(() => {
      const rows = this.orders.deliveredUntil(latest);
      for (const row of rows) this.moveTo(row, 'completed', undefined, null);
      return rows.length;
    });
  }

  cancelAsAdmin(admin: UserRow, id: string, reason: string) {
    this.transact(() => {
      this.cancel(this.require(id), admin, 'admin', reason);
    });
    return this.getForAdmin(id);
  }

  changeDeliveryAsAdmin(id: string, input: ChangeDeliveryInput) {
    this.transact(() => {
      this.changeDelivery(this.require(id), 'admin', input);
    });
    return this.getForAdmin(id);
  }

  /** Lets go of a customer who closes the account. What was sold stays, who bought it goes. */
  forgetCustomer(userId: string) {
    if (this.orders.countOpen(userId) > 0) {
      throw conflict('ORDERS_IN_PROGRESS', 'Finish or cancel every order first');
    }
    this.orders.removePersonalData(userId);
  }

  private changeDelivery(row: OrderRow, actor: Actor, input: ChangeDeliveryInput) {
    if (!canChangeDelivery(row.status, actor)) throw invalidChange(row.status);
    const recipientName = input.recipientName ?? row.recipient_name;
    this.orders.updateDelivery({
      ...row,
      recipient_name: recipientName,
      recipient_search: toSearchText(recipientName),
      phone: input.phone ?? row.phone,
      note: input.note ?? row.note,
      delivery_changed_at: new Date().toISOString(),
      delivery_changed_by: actor,
      ...input.shippingAddress,
    });
  }

  /** Records a step forward, together with what it means for sales and payment. */
  private moveTo(
    row: OrderRow,
    status: OrderStatus,
    by: UserRow | undefined,
    actor: OrderEventRow['actor'],
  ) {
    const now = new Date().toISOString();
    const updated: OrderRow = { ...row, status };
    if (status === 'confirmed') updated.confirmed_at = now;
    if (status === 'shipping') updated.shipped_at = now;
    if (status === 'delivered' || status === 'completed') {
      // A guest order skips `delivered`, so the goods count as sold on whichever comes first.
      if (!row.delivered_at) {
        updated.delivered_at = now;
        for (const item of this.orders.items(row.id)) {
          this.products.addSold(item.product_id, item.quantity);
        }
      }
    }
    if (status === 'completed') {
      updated.completed_at = now;
      updated.payment_status = 'paid';
    }
    this.orders.updateProgress(updated);
    this.record(updated, actor, by, now);
  }

  private cancel(row: OrderRow, by: UserRow | undefined, actor: Actor, reason: string) {
    if (!canCancel(row.status, actor)) throw invalidChange(row.status);
    for (const item of this.orders.items(row.id)) {
      this.products.returnStock(item.product_id, item.quantity);
      if (row.delivered_at) this.products.addSold(item.product_id, -item.quantity);
    }
    if (row.discount_code) this.discounts.giveBack(row.discount_code);
    const now = new Date().toISOString();
    const updated: OrderRow = {
      ...row,
      status: 'cancelled',
      cancelled_by: actor,
      cancel_reason: reason,
      cancelled_at: now,
      payment_status: row.payment_status === 'paid' ? 'refunded' : row.payment_status,
    };
    this.orders.updateProgress(updated);
    this.record(updated, actor, by, now);
  }

  private record(
    order: OrderRow,
    actor: OrderEventRow['actor'],
    by: UserRow | undefined,
    now: string,
  ) {
    this.orders.addEvent(order.id, {
      status: order.status,
      actor,
      user_id: by?.id ?? null,
      created_at: now,
    });
    this.onChange(order);
  }

  private customerActions(row: OrderRow): OrderAction[] {
    const actions = customerActions(row.status);
    return canRequestReturn(row, this.returnDays) ? [...actions, 'request_return'] : actions;
  }

  private view(row: OrderSummaryRow, allowedActions: OrderAction[]) {
    return toOrder(row, this.orders.items(row.id), allowedActions);
  }

  private viewWithoutAccount(row: OrderSummaryRow) {
    return this.view(row, row.user_id === null ? guestActions(row.status) : []);
  }

  private require(id: string): OrderSummaryRow {
    const row = this.orders.findById(id);
    if (!row) throw notFound('Order');
    return row;
  }

  private requireByCode({ code, phone }: LookupOrderInput): OrderSummaryRow {
    const row = this.orders.findByCode(code);
    if (!row || row.phone !== phone) throw notFound('Order');
    return row;
  }

  /** Somebody else's order answers 404, which does not reveal that it exists. */
  private requireOwn(user: UserRow, id: string): OrderSummaryRow {
    const row = this.require(id);
    if (row.user_id !== user.id) throw notFound('Order');
    return row;
  }
}
