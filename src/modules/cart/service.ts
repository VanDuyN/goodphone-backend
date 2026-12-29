import type { Transact } from '../../db/index.js';
import { conflict, notFound } from '../../lib/errors.js';
import type { ProductService } from '../products/index.js';
import { toLine } from './presenter.js';
import type { CartLine, CartRepository } from './repository.js';
import type { AddCartItemInput, Cart } from './schemas.js';

export const MAX_PER_PRODUCT = 10;

export class CartService {
  constructor(
    private readonly cart: CartRepository,
    private readonly products: ProductService,
    private readonly transact: Transact,
  ) {}

  get(userId: string): Cart {
    const items = this.cart.lines(userId).map((line) => toLine(line, line.quantity));
    return {
      items,
      totalQuantity: items.reduce((sum, item) => sum + item.quantity, 0),
      subtotal: items.reduce((sum, item) => sum + item.lineTotal, 0),
    };
  }

  add(userId: string, { productId, quantity }: AddCartItemInput) {
    return this.change(userId, productId, (current) => current + quantity);
  }

  set(userId: string, productId: string, quantity: number) {
    return this.change(userId, productId, (current) => {
      if (current === 0) throw notFound('Cart item');
      return quantity;
    });
  }

  remove(userId: string, productId: string) {
    if (!this.cart.remove(userId, productId)) throw notFound('Cart item');
    return this.get(userId);
  }

  clear(userId: string) {
    this.cart.clear(userId);
    return this.get(userId);
  }

  /** The lines as stored, for the checkout. */
  lines(userId: string): CartLine[] {
    return this.cart.lines(userId);
  }

  /** Takes ordered products out of the cart. */
  removeOrdered(userId: string, productIds: string[]) {
    for (const id of productIds) this.cart.remove(userId, id);
  }

  private change(userId: string, productId: string, next: (current: number) => number) {
    return this.transact(() => {
      const product = this.products.require(productId);
      const quantity = next(this.cart.quantityOf(userId, productId));
      if (quantity > MAX_PER_PRODUCT) {
        throw conflict('QUANTITY_LIMIT', `At most ${MAX_PER_PRODUCT} of one product`);
      }
      if (quantity > product.stock) {
        throw conflict('INSUFFICIENT_STOCK', `Only ${product.stock} left in stock`, [
          { field: productId, message: `Only ${product.stock} left in stock` },
        ]);
      }
      this.cart.setQuantity(userId, productId, quantity, new Date().toISOString());
      return this.get(userId);
    });
  }
}
