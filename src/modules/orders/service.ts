import { createHash, randomInt, randomUUID } from 'node:crypto';
import type { Db } from '../../db/index.js';
import { ApiError, conflict, notFound, unauthorized } from '../../lib/errors.js';
import { toPage } from '../../lib/pagination.js';
import { toSearchText } from '../../lib/search.js';
import type { AddressService } from '../addresses/service.js';
import { UserRepository, type UserRow } from '../auth/repository.js';
import { CartRepository } from '../cart/repository.js';
import { MAX_PER_PRODUCT, toLine } from '../cart/service.js';
import { ProductRepository, type ProductRow } from '../products/repository.js';
import {
  OrderRepository,
  type OrderEventRow,
  type OrderItemRow,
  type OrderRow,
  type OrderSummaryRow,
} from './repository.js';
import type {
  CreateOrderInput,
  ListAllOrdersQuery,
  ListOrdersQuery,
  LookupOrderInput,
  Purchase,
} from './schemas.js';
import {
  canCancel,
  canConfirmReceived,
  nextStatus,
  type Actor,
  type OrderStatus,
} from './status.js';

const MAX_PER_PRODUCT_GUEST = 5;

// No 0/O, 1/I/L or U, so a code can be read out over the phone.
const CODE_ALPHABET = '23456789ABCDEFGHJKMNPQRSTVWXYZ';

const createCode = () =>
  `GP-${Array.from({ length: 8 }, () => CODE_ALPHABET[randomInt(CODE_ALPHABET.length)]).join('')}`;

interface Line {
  product: ProductRow;
  quantity: number;
}

function toOrderSummary(row: OrderSummaryRow, allowedActions: string[]) {
  return {
    id: row.id,
    code: row.code,
    isGuest: row.user_id === null,
    status: row.status,
    cancelledBy: row.cancelled_by,
    cancelReason: row.cancel_reason,
    recipientName: row.recipient_name,
    phone: row.phone,
    itemCount: row.item_count,
    subtotal: row.subtotal,
    shippingFee: row.shipping_fee,
    total: row.total,
    payment: {
      method: row.payment_method,
      status: row.payment_status,
      reference: row.payment_reference,
    },
    allowedActions,
    createdAt: row.created_at,
    confirmedAt: row.confirmed_at,
    shippedAt: row.shipped_at,
    deliveredAt: row.delivered_at,
    completedAt: row.completed_at,
    cancelledAt: row.cancelled_at,
  };
}

function toOrder(row: OrderSummaryRow, items: OrderItemRow[], allowedActions: string[]) {
  return {
    ...toOrderSummary(row, allowedActions),
    shippingAddress: {
      street: row.street,
      ward: row.ward,
      district: row.district,
      city: row.city,
    },
    note: row.note,
    items: items.map((item) => ({
      productId: item.product_id,
      name: item.name,
      imageUrl: item.image_url,
      unitPrice: item.unit_price,
      quantity: item.quantity,
      lineTotal: item.unit_price * item.quantity,
    })),
  };
}

function customerActions({ status }: OrderRow): string[] {
  const actions: string[] = [];
  if (canCancel(status, 'customer')) actions.push('cancel');
  if (canConfirmReceived(status)) actions.push('confirm_received');
  return actions;
}

function adminActions({ status }: OrderRow): string[] {
  const actions: string[] = [];
  if (canCancel(status, 'admin')) actions.push('cancel');
  if (nextStatus(status, false)) actions.push('advance');
  return actions;
}

const invalidChange = (status: OrderStatus) =>
  conflict('INVALID_STATUS_CHANGE', `Not possible while the order is ${status}`);

/** Leaves out `expectedTotal`: the price may have moved since, but the order is still the same. */
const hashOf = (input: CreateOrderInput) =>
  createHash('sha256')
    .update(JSON.stringify({ ...input, expectedTotal: undefined }))
    .digest('hex');

export class OrderService {
  private readonly orders: OrderRepository;
  private readonly products: ProductRepository;
  private readonly cart: CartRepository;
  private readonly users: UserRepository;

  constructor(
    private readonly db: Db,
    private readonly addresses: AddressService,
    private readonly shippingFee: number,
  ) {
    this.orders = new OrderRepository(db);
    this.products = new ProductRepository(db);
    this.cart = new CartRepository(db);
    this.users = new UserRepository(db);
  }

  quote(user: UserRow | undefined, purchase: Purchase) {
    const lines = this.resolveLines(user, purchase);
    return {
      items: lines.map(({ product, quantity }) => toLine(product, quantity)),
      ...this.totals(lines),
    };
  }

  /**
   * Everything happens in one write transaction: SQLite lets one writer in at a
   * time, so two customers can never both take the last phone.
   */
  /**
   * With a `requestKey`, sending the same order again returns the first one. A phone that lost its
   * connection before the answer came can therefore safely repeat the request.
   */
  create(user: UserRow | undefined, input: CreateOrderInput, requestKey?: string) {
    const request = requestKey ? { key: requestKey, hash: hashOf(input) } : undefined;
    const order = this.db
      .transaction(() => {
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

        const totals = this.totals(lines);
        if (input.expectedTotal !== undefined && input.expectedTotal !== totals.total) {
          throw conflict('TOTAL_CHANGED', `The total is now ${totals.total}`);
        }

        const row = this.buildOrder(user, input, totals, request);
        for (const { product, quantity } of lines) this.products.takeStock(product.id, quantity);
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
        this.record(row, 'pending', user ? 'customer' : 'guest', user, row.created_at);

        if (user && input.cartProductIds) {
          for (const { product } of lines) this.cart.remove(user.id, product.id);
        }
        if (user && input.saveAddress) {
          this.addresses.saveAsDefault(user.id, input.shippingAddress);
        }
        return row;
      })
      .immediate();
    return user ? this.getForCustomer(user, order.id) : this.view(this.require(order.id), []);
  }

  listForCustomer(user: UserRow, query: ListOrdersQuery) {
    const { rows, total } = this.orders.listOfUser(user.id, query);
    return toPage(
      rows.map((row) => toOrderSummary(row, customerActions(row))),
      total,
      query,
    );
  }

  getForCustomer(user: UserRow, id: string) {
    const row = this.requireOwn(user, id);
    return this.view(row, customerActions(row));
  }

  lookup({ code, phone }: LookupOrderInput) {
    const row = this.orders.findByCode(code);
    if (!row || row.phone !== phone) throw notFound('Order');
    return this.view(row, []);
  }

  cancelAsCustomer(user: UserRow, id: string, reason: string) {
    this.db
      .transaction(() => this.cancel(this.requireOwn(user, id), user, 'customer', reason))
      .immediate();
    return this.getForCustomer(user, id);
  }

  confirmReceived(user: UserRow, id: string) {
    this.db
      .transaction(() => {
        const row = this.requireOwn(user, id);
        if (!canConfirmReceived(row.status)) throw invalidChange(row.status);
        this.moveTo(row, 'completed', user, 'customer');
      })
      .immediate();
    return this.getForCustomer(user, id);
  }

  listForAdmin(query: ListAllOrdersQuery) {
    const { rows, total } = this.orders.listAll(query);
    return toPage(
      rows.map((row) => ({ ...toOrderSummary(row, adminActions(row)), ...this.adminFields(row) })),
      total,
      query,
    );
  }

  getForAdmin(id: string) {
    const row = this.require(id);
    return {
      ...this.view(row, adminActions(row)),
      ...this.adminFields(row),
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
    this.db
      .transaction(() => {
        const row = this.require(id);
        const next = nextStatus(row.status, row.user_id === null);
        if (row.status !== from || !next) throw invalidChange(row.status);
        this.moveTo(row, next, admin, 'admin');
      })
      .immediate();
    return this.getForAdmin(id);
  }

  cancelAsAdmin(admin: UserRow, id: string, reason: string) {
    this.db.transaction(() => this.cancel(this.require(id), admin, 'admin', reason)).immediate();
    return this.getForAdmin(id);
  }

  private adminFields(row: OrderRow) {
    const customer = row.user_id ? this.users.findById(row.user_id) : undefined;
    return {
      customer: customer
        ? {
            id: customer.id,
            email: customer.email,
            firstName: customer.first_name,
            lastName: customer.last_name,
          }
        : null,
      nextStatus: nextStatus(row.status, row.user_id === null),
    };
  }

  /** Records a step forward, together with what it means for sales and payment. */
  private moveTo(row: OrderRow, status: OrderStatus, by: UserRow, actor: Actor) {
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
    this.record(row, status, actor, by, now);
  }

  private cancel(row: OrderRow, by: UserRow, actor: Actor, reason: string) {
    if (!canCancel(row.status, actor)) throw invalidChange(row.status);
    for (const item of this.orders.items(row.id)) {
      this.products.returnStock(item.product_id, item.quantity);
      if (row.delivered_at) this.products.addSold(item.product_id, -item.quantity);
    }
    const now = new Date().toISOString();
    this.orders.updateProgress({
      ...row,
      status: 'cancelled',
      cancelled_by: actor,
      cancel_reason: reason,
      cancelled_at: now,
      payment_status: row.payment_status === 'paid' ? 'refunded' : row.payment_status,
    });
    this.record(row, 'cancelled', actor, by, now);
  }

  private record(
    order: OrderRow,
    status: OrderStatus,
    actor: OrderEventRow['actor'],
    by: UserRow | undefined,
    now: string,
  ) {
    this.orders.addEvent(order.id, { status, actor, user_id: by?.id ?? null, created_at: now });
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
      const product = this.products.findById(productId);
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

  private totals(lines: Line[]) {
    const subtotal = lines.reduce(
      (sum, { product, quantity }) => sum + product.price * quantity,
      0,
    );
    return { subtotal, shippingFee: this.shippingFee, total: subtotal + this.shippingFee };
  }

  private buildOrder(
    user: UserRow | undefined,
    input: CreateOrderInput,
    totals: { subtotal: number; shippingFee: number; total: number },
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

  private view(row: OrderSummaryRow, allowedActions: string[]) {
    return toOrder(row, this.orders.items(row.id), allowedActions);
  }

  private require(id: string): OrderSummaryRow {
    const row = this.orders.findById(id);
    if (!row) throw notFound('Order');
    return row;
  }

  /** Somebody else's order answers 404, which does not reveal that it exists. */
  private requireOwn(user: UserRow, id: string): OrderSummaryRow {
    const row = this.require(id);
    if (row.user_id !== user.id) throw notFound('Order');
    return row;
  }
}
