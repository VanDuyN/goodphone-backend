import type { Db } from '../../db/index.js';
import type { ProductRow } from '../products/index.js';

export interface CartLine extends ProductRow {
  quantity: number;
}

export class CartRepository {
  constructor(private readonly db: Db) {}

  /** Cart lines with their products, in the order they were added. */
  lines(userId: string): CartLine[] {
    return this.db
      .prepare<[string], CartLine>(
        `SELECT products.*, cart_items.quantity
         FROM cart_items JOIN products ON products.id = cart_items.product_id
         WHERE cart_items.user_id = ? AND products.deleted_at IS NULL
         ORDER BY cart_items.added_at, products.id`,
      )
      .all(userId);
  }

  quantityOf(userId: string, productId: string): number {
    const row = this.db
      .prepare<[string, string], { quantity: number }>(
        'SELECT quantity FROM cart_items WHERE user_id = ? AND product_id = ?',
      )
      .get(userId, productId);
    return row?.quantity ?? 0;
  }

  setQuantity(userId: string, productId: string, quantity: number, now: string) {
    this.db
      .prepare(
        `INSERT INTO cart_items (user_id, product_id, quantity, added_at) VALUES (?, ?, ?, ?)
         ON CONFLICT (user_id, product_id) DO UPDATE SET quantity = excluded.quantity`,
      )
      .run(userId, productId, quantity, now);
  }

  /** Returns false when the product was not in the cart. */
  remove(userId: string, productId: string): boolean {
    const result = this.db
      .prepare('DELETE FROM cart_items WHERE user_id = ? AND product_id = ?')
      .run(userId, productId);
    return result.changes === 1;
  }

  removeFromAll(productId: string) {
    this.db.prepare('DELETE FROM cart_items WHERE product_id = ?').run(productId);
  }

  clear(userId: string) {
    this.db.prepare('DELETE FROM cart_items WHERE user_id = ?').run(userId);
  }
}
