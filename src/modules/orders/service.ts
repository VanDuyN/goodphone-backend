import { createHash, randomInt, randomUUID } from 'node:crypto';
import type { Transact } from '../../db/index.js';
import { ApiError, conflict, notFound, unauthorized } from '../../lib/errors.js';
import { toPage } from '../../lib/pagination.js';
import { toSearchText } from '../../lib/search.js';
import type { AddressService } from '../addresses/index.js';
import type { UserRow } from '../auth/index.js';
import { MAX_PER_PRODUCT, toLine, type CartService } from '../cart/index.js';
import type { DiscountService } from '../discounts/index.js';
import type { ProductRow, ProductService } from '../products/index.js';
import { toOrderCsv } from './export.js';
import { toAdminFields, toOrder, toOrderSummary } from './presenter.js';
import type { OrderEventRow, OrderRepository, OrderRow, OrderSummaryRow } from './repository.js';
import type {
  CreateOrderInput,
  ExportOrdersQuery,
  ListAllOrdersQuery,
  ListOrdersQuery,
  CancelByLookupInput,
  ChangeDeliveryInput,
  LookupOrderInput,
  Purchase,
  Quote,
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

const MAX_PER_PRODUCT_GUEST = 5;
// The server answers nobody else while it writes the file, so the file has to stay small.
const MAX_EXPORTED = 5000;

const DAY_MS = 86_400_000;

// No 0/O, 1/I/L or U, so a code can be read out over the phone.
const CODE_ALPHABET = '23456789ABCDEFGHJKMNPQRSTVWXYZ';

const createCode = () =>
  `GP-${Array.from({ length: 8 }, () => CODE_ALPHABET[randomInt(CODE_ALPHABET.length)]).join('')}`;

interface Totals {
  subtotal: number;
  discountCode: string | null;
  discount: number;
  shippingFee: number;
  total: number;
}

interface Line {
  product: ProductRow;
  quantity: number;
}

const invalidChange = (status: OrderStatus) =>
  conflict('INVALID_STATUS_CHANGE', `Not possible while the order is ${status}`);

/** Leaves out `expectedTotal`: the price may have moved since, but the order is still the same. */
const hashOf = (input: CreateOrderInput) =>
  createHash('sha256')
    .update(JSON.stringify({ ...input, expectedTotal: undefined }))
    .digest('hex');

export class OrderService {
  constructor(
    private readonly orders: OrderRepository,
    private readonly products: ProductService,
    private readonly cart: CartService,
    private readonly addresses: AddressService,
    private readonly discounts: DiscountService,
    private readonly transact: Transact,
    private readonly shippingFee: number,
    /** Called after an order was placed, moved on or cancelled, in the transaction that saves it. */
    private readonly onChange: (order: OrderRow) => void,
  ) {}

  quote(user: UserRow | undefined, purchase: Purchase): Quote {
    const lines = this.resolveLines(user, purchase);
    return {
      items: lines.map(({ product, quantity }) => toLine(product, quantity)),
      ...this.totals(lines, purchase.discountCode),
    };
  }

  /**
   * Everything happens in one write transaction: SQLite lets one writer in at a
   * time, so two customers can never both take the last phone.
   *
   * With a `requestKey`, sending the same order again returns the first one. A phone that lost its
   * connection before the answer came can therefore safely repeat the request.
   */
  create(user: UserRow | undefined, input: CreateOrderInput, requestKey?: string) {
    const request = requestKey ? { key: requestKey, hash: hashOf(input) } : undefined;
    const order = this.transact(() => {
      const placed = request && this.orders.findByRequestKey(user?.id, request.key);
      if (placed) {
        if (placed.request_hash === request.hash) return placed;
        throw conflict('IDEMPOTENCY_KEY_REUSED', 'This key already belongs to another order', [
          { field: 'code', message: placed.code },
        ]);
      }

      const lines = this.resolveLines(user, input);
      const missing = lines.filter(({ product, quantity }) => product.stock < quantity);
      if (missing.length > 0) {
        throw conflict(
          'INSUFFICIENT_STOCK',
          'Some products do not have enough stock',
          missing.map(({ product }) => ({
            field: product.id,
            message: `Only ${product.stock} of ${product.name} left`,
          })),
        );
      }

      const totals = this.totals(lines, input.discountCode);
      if (input.expectedTotal !== undefined && input.expectedTotal !== totals.total) {
        throw conflict('TOTAL_CHANGED', `The total is now ${totals.total}`);
      }

      const row = this.buildOrder(user, input, totals, request);
      for (const { product, quantity } of lines) this.products.takeStock(product.id, quantity);
      if (totals.discountCode) this.discounts.countUse(totals.discountCode);
      this.orders.insert(
        row,
        lines.map(({ product, quantity }, position) => ({
          order_id: row.id,
          product_id: product.id,
          position,
          name: product.name,
          image_url: product.image_url,
          unit_price: product.price,
          quantity,
        })),
      );
      this.record(row, user ? 'customer' : 'guest', user, row.created_at);

      if (user && input.cartProductIds) {
        this.cart.removeOrdered(user.id, input.cartProductIds);
      }
      if (user && input.saveAddress) {
        this.addresses.saveAsDefault(user.id, input.shippingAddress);
      }
      return row;
    });
    return user
      ? this.getForCustomer(user, order.id)
      : this.viewWithoutAccount(this.require(order.id));
  }

  listForCustomer(user: UserRow, query: ListOrdersQuery) {
    const { rows, total } = this.orders.listOfUser(user.id, query);
    return toPage(
      rows.map((row) => toOrderSummary(row, customerActions(row.status))),
      total,
      query,
    );
  }

  getForCustomer(user: UserRow, id: string) {
    const row = this.requireOwn(user, id);
    return this.view(row, customerActions(row.status));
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
        ...toOrderSummary(row, adminActions(row.status)),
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
      ...this.view(row, adminActions(row.status)),
      ...toAdminFields(row),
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

  private resolveLines(user: UserRow | undefined, purchase: Purchase): Line[] {
    if (purchase.cartProductIds) {
      if (!user) throw unauthorized('UNAUTHORIZED', 'Sign in to order from the cart');
      const inCart = new Map(this.cart.lines(user.id).map((line) => [line.id, line]));
      return purchase.cartProductIds.map((id) => {
        const line = inCart.get(id);
        if (!line) {
          throw conflict('CART_ITEM_MISSING', 'A chosen product is no longer in the cart', [
            { field: id, message: 'Not in the cart' },
          ]);
        }
        return { product: line, quantity: line.quantity };
      });
    }

    const limit = user ? MAX_PER_PRODUCT : MAX_PER_PRODUCT_GUEST;
    return (purchase.items ?? []).map(({ productId, quantity }) => {
      const product = this.products.find(productId);
      if (!product) {
        throw conflict('PRODUCT_UNAVAILABLE', 'A product is no longer sold', [
          { field: productId, message: 'No longer sold' },
        ]);
      }
      if (quantity > limit) {
        throw conflict('QUANTITY_LIMIT', `At most ${limit} of one product`, [
          { field: productId, message: `At most ${limit}` },
        ]);
      }
      return { product, quantity };
    });
  }

  private totals(lines: Line[], discountCode: string | null = null): Totals {
    const subtotal = lines.reduce(
      (sum, { product, quantity }) => sum + product.price * quantity,
      0,
    );
    const discount = discountCode ? this.discounts.amountFor(discountCode, subtotal) : 0;
    const { shippingFee } = this;
    return {
      subtotal,
      discountCode,
      discount,
      shippingFee,
      total: subtotal - discount + shippingFee,
    };
  }

  private buildOrder(
    user: UserRow | undefined,
    input: CreateOrderInput,
    totals: Totals,
    request?: { key: string; hash: string },
  ): OrderRow {
    // There is no payment provider: `mock_card` only pretends that one said yes.
    const isMockCard = input.paymentMethod === 'mock_card';
    return {
      id: randomUUID(),
      code: this.unusedCode(),
      user_id: user?.id ?? null,
      status: 'pending',
      cancelled_by: null,
      cancel_reason: null,
      recipient_name: input.recipientName,
      recipient_search: toSearchText(input.recipientName),
      phone: input.phone,
      ...input.shippingAddress,
      note: input.note,
      subtotal: totals.subtotal,
      discount: totals.discount,
      discount_code: totals.discountCode,
      shipping_fee: totals.shippingFee,
      total: totals.total,
      payment_method: input.paymentMethod,
      payment_status: isMockCard ? 'paid' : 'unpaid',
      payment_reference: isMockCard ? `MOCK-${randomUUID()}` : null,
      request_key: request?.key ?? null,
      request_hash: request?.hash ?? null,
      created_at: new Date().toISOString(),
      confirmed_at: null,
      shipped_at: null,
      delivered_at: null,
      completed_at: null,
      cancelled_at: null,
    };
  }

  private unusedCode(): string {
    for (let attempt = 0; attempt < 5; attempt++) {
      const code = createCode();
      if (!this.orders.findByCode(code)) return code;
    }
    throw new ApiError(500, 'INTERNAL_ERROR', 'Could not create an order code');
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
