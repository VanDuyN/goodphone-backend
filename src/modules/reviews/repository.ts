import type { Db } from '../../db/index.js';
import { offsetOf, type PageRequest } from '../../lib/pagination.js';

export interface ReviewRow {
  id: string;
  product_id: string;
  user_id: string;
  rating: number;
  comment: string;
  created_at: string;
  updated_at: string;
}

export interface ReviewWithAuthor extends ReviewRow {
  first_name: string;
  last_name: string;
}

const SELECT = `SELECT reviews.*, users.first_name, users.last_name
                FROM reviews JOIN users ON users.id = reviews.user_id`;

export class ReviewRepository {
  constructor(private readonly db: Db) {}

  list(productId: string, page: PageRequest): { rows: ReviewWithAuthor[]; total: number } {
    const rows = this.db
      .prepare<[string, number, number], ReviewWithAuthor>(
        `${SELECT} WHERE reviews.product_id = ?
         ORDER BY reviews.created_at DESC, reviews.id LIMIT ? OFFSET ?`,
      )
      .all(productId, page.limit, offsetOf(page));
    const count = this.db
      .prepare<[string], { total: number }>(
        'SELECT COUNT(*) AS total FROM reviews WHERE product_id = ?',
      )
      .get(productId);
    return { rows, total: count?.total ?? 0 };
  }

  findByUser(productId: string, userId: string): ReviewWithAuthor | undefined {
    return this.db
      .prepare<[string, string], ReviewWithAuthor>(
        `${SELECT} WHERE reviews.product_id = ? AND reviews.user_id = ?`,
      )
      .get(productId, userId);
  }

  /** Whether the customer has a finished order with this product in it. */
  hasBought(productId: string, userId: string): boolean {
    return (
      this.db
        .prepare(
          `SELECT 1 FROM order_items JOIN orders ON orders.id = order_items.order_id
           WHERE order_items.product_id = ? AND orders.user_id = ? AND orders.status = 'completed'
           LIMIT 1`,
        )
        .get(productId, userId) !== undefined
    );
  }

  /** Writes the review and brings the product's average up to date in the same transaction. */
  save(row: ReviewRow) {
    this.db.transaction(() => {
      this.db
        .prepare(
          `INSERT INTO reviews (id, product_id, user_id, rating, comment, created_at, updated_at)
           VALUES (@id, @product_id, @user_id, @rating, @comment, @created_at, @updated_at)
           ON CONFLICT (product_id, user_id) DO UPDATE SET
             rating = excluded.rating, comment = excluded.comment, updated_at = excluded.updated_at`,
        )
        .run(row);
      this.refreshAverage(row.product_id);
    })();
  }

  deleteByUser(productId: string, userId: string) {
    this.db.transaction(() => {
      this.db
        .prepare('DELETE FROM reviews WHERE product_id = ? AND user_id = ?')
        .run(productId, userId);
      this.refreshAverage(productId);
    })();
  }

  deleteAllByUser(userId: string) {
    this.db.transaction(() => {
      const deleted = this.db
        .prepare<[string], { product_id: string }>(
          'DELETE FROM reviews WHERE user_id = ? RETURNING product_id',
        )
        .all(userId);
      for (const review of deleted) this.refreshAverage(review.product_id);
    })();
  }

  /** Returns false when there is no such review. */
  deleteById(id: string): boolean {
    return this.db.transaction(() => {
      const deleted = this.db
        .prepare<[string], { product_id: string }>(
          'DELETE FROM reviews WHERE id = ? RETURNING product_id',
        )
        .get(id);
      if (deleted) this.refreshAverage(deleted.product_id);
      return deleted !== undefined;
    })();
  }

  private refreshAverage(productId: string) {
    this.db
      .prepare(
        `UPDATE products SET (rating, rating_count) =
           (SELECT COALESCE(AVG(rating), 0), COUNT(*) FROM reviews WHERE product_id = products.id)
         WHERE id = ?`,
      )
      .run(productId);
  }
}
