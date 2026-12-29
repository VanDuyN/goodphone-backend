import type { Db } from '../../db/index.js';
import { conflict, notFound } from '../../lib/errors.js';
import { ProductRepository, type ProductRow } from '../products/repository.js';
import { toProductSummary } from '../products/service.js';
import { CartRepository } from './repository.js';
import type { AddCartItemInput } from './schemas.js';

export const MAX_PER_PRODUCT = 10;

/** One product and how many of it, as shown in the cart and in a quote. */
export function toLine(product: ProductRow, quantity: number) {
  return {
    product: toProductSummary(product),
    quantity,
    lineTotal: product.price * quantity,
    available: product.stock >= quantity,
  };
}

export class CartService {
  private readonly cart: CartRepository;
  private readonly products: ProductRepository;

  constructor(private readonly db: Db) {
    this.cart = new CartRepository(db);
    this.products = new ProductRepository(db);
  }

  get(userId: string) {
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

  private change(userId: string, productId: string, next: (current: number) => number) {
    return this.db
      .transaction(() => {
        const product = this.products.findById(productId);
        if (!product) throw notFound('Product');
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
      })
      .immediate();
  }
}
