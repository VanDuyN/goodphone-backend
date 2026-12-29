import { and, eq, getTableColumns } from 'drizzle-orm';
import type { Queries } from '../../db/index.js';
import { cartItems, products } from '../../db/schema.js';
import { shownToCustomers, type ProductRow } from '../products/index.js';

export interface CartLine extends ProductRow {
  quantity: number;
}

const lineOf = (userId: string, productId: string) =>
  and(eq(cartItems.user_id, userId), eq(cartItems.product_id, productId));

export class CartRepository {
  constructor(private readonly db: Queries) {}

  /** Cart lines with their products, in the order they were added. */
  lines(userId: string): CartLine[] {
    return this.db
      .select({ ...getTableColumns(products), quantity: cartItems.quantity })
      .from(cartItems)
      .innerJoin(products, eq(products.id, cartItems.product_id))
      .where(and(eq(cartItems.user_id, userId), shownToCustomers()))
      .orderBy(cartItems.added_at, products.id)
      .all();
  }

  quantityOf(userId: string, productId: string): number {
    const line = this.db
      .select({ quantity: cartItems.quantity })
      .from(cartItems)
      .where(lineOf(userId, productId))
      .get();
    return line?.quantity ?? 0;
  }

  setQuantity(userId: string, productId: string, quantity: number, now: string) {
    this.db
      .insert(cartItems)
      .values({ user_id: userId, product_id: productId, quantity, added_at: now })
      .onConflictDoUpdate({
        target: [cartItems.user_id, cartItems.product_id],
        set: { quantity },
      })
      .run();
  }

  /** Returns false when the product was not in the cart. */
  remove(userId: string, productId: string): boolean {
    return this.db.delete(cartItems).where(lineOf(userId, productId)).run().changes === 1;
  }

  removeFromAll(productId: string) {
    this.db.delete(cartItems).where(eq(cartItems.product_id, productId)).run();
  }

  clear(userId: string) {
    this.db.delete(cartItems).where(eq(cartItems.user_id, userId)).run();
  }
}
