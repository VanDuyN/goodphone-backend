import { createHash, randomInt, randomUUID } from 'node:crypto';
import type { Transact } from '../../db/index.js';
import { ApiError, conflict, unauthorized } from '../../lib/errors.js';
import { toSearchText } from '../../lib/search.js';
import type { AddressService } from '../addresses/index.js';
import type { UserRow } from '../auth/index.js';
import { MAX_PER_PRODUCT, toLine, type CartService } from '../cart/index.js';
import type { DiscountService } from '../discounts/index.js';
import type { ProductRow, ProductService } from '../products/index.js';
import type { OrderRepository, OrderRow } from './repository.js';
import type { CreateOrderInput, Purchase, Quote } from './schemas.js';
import type { OrderService } from './service.js';

const MAX_PER_PRODUCT_GUEST = 5;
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

/** Leaves out `expectedTotal`: the price may have moved since, but the order is still the same. */
const hashOf = (input: CreateOrderInput) =>
  createHash('sha256')
    .update(JSON.stringify({ ...input, expectedTotal: undefined }))
    .digest('hex');

/** From chosen phones to a saved order. What happens to the order afterwards is `OrderService`. */
export class CheckoutService {
  constructor(
    private readonly orders: OrderService,
    private readonly repository: OrderRepository,
    private readonly products: ProductService,
    private readonly cart: CartService,
    private readonly addresses: AddressService,
    private readonly discounts: DiscountService,
    private readonly transact: Transact,
    private readonly shippingFee: number,
  ) {}

  quote(user: UserRow | undefined, purchase: Purchase): Quote {
    const lines = this.resolveLines(user, purchase);
    return {
      items: lines.map(({ product, quantity }) => toLine(product, quantity)),
      ...this.totals(user, lines, purchase.discountCode),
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
      const placed = request && this.repository.findByRequestKey(user?.id, request.key);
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

      const totals = this.totals(user, lines, input.discountCode);
      if (input.expectedTotal !== undefined && input.expectedTotal !== totals.total) {
        throw conflict('TOTAL_CHANGED', `The total is now ${totals.total}`);
      }

      const row = this.buildOrder(user, input, totals, request);
      for (const { product, quantity } of lines) this.products.takeStock(product.id, quantity);
      if (totals.discountCode) this.discounts.countUse(totals.discountCode);
      const items = lines.map(({ product, quantity }, position) => ({
        order_id: row.id,
        product_id: product.id,
        position,
        name: product.name,
        image_url: product.image_url,
        unit_price: product.price,
        quantity,
      }));
      this.orders.place(row, items, user);

      if (user && input.cartProductIds) {
        this.cart.removeOrdered(user.id, input.cartProductIds);
      }
      if (user && input.saveAddress) {
        this.addresses.saveAsDefault(user.id, input.shippingAddress);
      }
      return row;
    });
    return user ? this.orders.getForCustomer(user, order.id) : this.orders.getForGuest(order.id);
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

  private totals(
    user: UserRow | undefined,
    lines: Line[],
    discountCode: string | null = null,
  ): Totals {
    const subtotal = lines.reduce(
      (sum, { product, quantity }) => sum + product.price * quantity,
      0,
    );
    const buyer = user && {
      hasUsed: (code: string) => this.repository.hasUsedDiscount(user.id, code),
    };
    const discount = discountCode ? this.discounts.amountFor(discountCode, subtotal, buyer) : 0;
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
      delivery_changed_at: null,
      delivery_changed_by: null,
      return_status: null,
      return_reason: null,
      return_answer: null,
      return_requested_at: null,
      return_decided_at: null,
      refunded_at: null,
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
      if (!this.repository.findByCode(code)) return code;
    }
    throw new ApiError(500, 'INTERNAL_ERROR', 'Could not create an order code');
  }
}
