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

  /** Writes the review, or replaces the one this customer wrote before. */
  save(row: ReviewRow) {
    this.db
      .prepare(
        `INSERT INTO reviews (id, product_id, user_id, rating, comment, created_at, updated_at)
         VALUES (@id, @product_id, @user_id, @rating, @comment, @created_at, @updated_at)
         ON CONFLICT (product_id, user_id) DO UPDATE SET
           rating = excluded.rating, comment = excluded.comment, updated_at = excluded.updated_at`,
      )
      .run(row);
  }

  deleteByUser(productId: string, userId: string) {
    this.db
      .prepare('DELETE FROM reviews WHERE product_id = ? AND user_id = ?')
      .run(productId, userId);
  }

  /** Returns the products that lost a review. */
  deleteAllByUser(userId: string): string[] {
    return this.db
      .prepare<[string], { product_id: string }>(
        'DELETE FROM reviews WHERE user_id = ? RETURNING product_id',
      )
      .all(userId)
      .map((row) => row.product_id);
  }

  /** Returns the product the review was about, or undefined when there is no such review. */
  deleteById(id: string): string | undefined {
    return this.db
      .prepare<[string], { product_id: string }>(
        'DELETE FROM reviews WHERE id = ? RETURNING product_id',
      )
      .get(id)?.product_id;
  }

  averageOf(productId: string): { average: number; count: number } {
    const row = this.db
      .prepare<[string], { average: number; count: number }>(
        `SELECT COALESCE(AVG(rating), 0) AS average, COUNT(*) AS count
         FROM reviews WHERE product_id = ?`,
      )
      .get(productId);
    return row ?? { average: 0, count: 0 };
  }
}
