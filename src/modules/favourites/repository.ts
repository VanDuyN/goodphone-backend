import type { Db } from '../../db/index.js';
import { offsetOf, type PageRequest } from '../../lib/pagination.js';
import type { ProductRow } from '../products/repository.js';

// Deleted products stay in the table but are never shown.
const FROM = `FROM favourites JOIN products ON products.id = favourites.product_id
              WHERE favourites.user_id = ? AND products.deleted_at IS NULL`;
const NEWEST = 'ORDER BY favourites.added_at DESC, products.id';

export class FavouriteRepository {
  constructor(private readonly db: Db) {}

  list(userId: string, page: PageRequest): { rows: ProductRow[]; total: number } {
    const rows = this.db
      .prepare<[string, number, number], ProductRow>(
        `SELECT products.* ${FROM} ${NEWEST} LIMIT ? OFFSET ?`,
      )
      .all(userId, page.limit, offsetOf(page));
    const count = this.db
      .prepare<[string], { total: number }>(`SELECT COUNT(*) AS total ${FROM}`)
      .get(userId);
    return { rows, total: count?.total ?? 0 };
  }

  productIds(userId: string): string[] {
    return this.db
      .prepare<[string], { id: string }>(`SELECT products.id ${FROM} ${NEWEST}`)
      .all(userId)
      .map((row) => row.id);
  }

  add(userId: string, productId: string, now: string) {
    this.db
      .prepare(
        `INSERT INTO favourites (user_id, product_id, added_at) VALUES (?, ?, ?)
         ON CONFLICT DO NOTHING`,
      )
      .run(userId, productId, now);
  }

  remove(userId: string, productId: string) {
    this.db
      .prepare('DELETE FROM favourites WHERE user_id = ? AND product_id = ?')
      .run(userId, productId);
  }
}
