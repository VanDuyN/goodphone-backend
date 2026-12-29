import type { Db } from '../../db/index.js';
import { offsetOf } from '../../lib/pagination.js';
import { containsPattern, toSearchText } from '../../lib/search.js';
import type { ListProductsQuery } from './schemas.js';

export interface ProductRow {
  id: string;
  name: string;
  name_search: string;
  brand: string;
  price: number;
  stock: number;
  sold: number;
  rating: number;
  rating_count: number;
  image_url: string | null;
  specs: string;
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
}

/** Brands with a section of their own on the home screen; `other` is everything else. */
export const MAIN_BRANDS = ['iPhone', 'Samsung', 'Xiaomi', 'OPPO'] as const;

// `id` closes every order so that pages never overlap when values are equal.
const ORDER_BY: Record<ListProductsQuery['sort'], string> = {
  newest: 'created_at DESC, id',
  price_asc: 'price ASC, id',
  price_desc: 'price DESC, id',
  best_selling: 'sold DESC, id',
  name: 'name_search ASC, id',
  stock_asc: 'stock ASC, id',
};

export class ProductRepository {
  constructor(private readonly db: Db) {}

  findById(id: string): ProductRow | undefined {
    return this.db
      .prepare<[string], ProductRow>('SELECT * FROM products WHERE id = ? AND deleted_at IS NULL')
      .get(id);
  }

  list(query: ListProductsQuery): { rows: ProductRow[]; total: number } {
    const where = ['deleted_at IS NULL'];
    const params: (string | number)[] = [];

    if (query.q) {
      where.push(`name_search LIKE ? ESCAPE '\\'`);
      params.push(containsPattern(toSearchText(query.q)));
    }
    if (query.brand?.toLowerCase() === 'other') {
      where.push(`brand NOT IN (${MAIN_BRANDS.map(() => '?').join(', ')})`);
      params.push(...MAIN_BRANDS);
    } else if (query.brand) {
      where.push('brand = ?');
      params.push(query.brand);
    }
    if (query.minPrice !== undefined) {
      where.push('price >= ?');
      params.push(query.minPrice);
    }
    if (query.maxPrice !== undefined) {
      where.push('price <= ?');
      params.push(query.maxPrice);
    }
    if (query.inStock === 'true') where.push('stock > 0');
    if (query.maxStock !== undefined) {
      where.push('stock <= ?');
      params.push(query.maxStock);
    }

    const condition = where.join(' AND ');
    const rows = this.db
      .prepare<(string | number)[], ProductRow>(
        `SELECT * FROM products WHERE ${condition} ORDER BY ${ORDER_BY[query.sort]} LIMIT ? OFFSET ?`,
      )
      .all(...params, query.limit, offsetOf(query));
    const count = this.db
      .prepare<(string | number)[], { total: number }>(
        `SELECT COUNT(*) AS total FROM products WHERE ${condition}`,
      )
      .get(...params);
    return { rows, total: count?.total ?? 0 };
  }

  brands(): { name: string; productCount: number }[] {
    return this.db
      .prepare<[], { name: string; productCount: number }>(
        `SELECT MIN(brand) AS name, COUNT(*) AS productCount FROM products
         WHERE deleted_at IS NULL GROUP BY brand ORDER BY brand`,
      )
      .all();
  }

  /** Counts deleted products too. */
  hasAny(): boolean {
    return this.db.prepare('SELECT 1 FROM products LIMIT 1').get() !== undefined;
  }

  insert(row: ProductRow) {
    this.db
      .prepare(
        `INSERT INTO products (id, name, name_search, brand, price, stock, sold, rating, image_url,
                               specs, created_at, updated_at, deleted_at)
         VALUES (@id, @name, @name_search, @brand, @price, @stock, @sold, @rating, @image_url,
                 @specs, @created_at, @updated_at, @deleted_at)`,
      )
      .run(row);
  }

  /** Writes what an admin can edit. `sold` and `rating` belong to the order and review code. */
  update(row: ProductRow) {
    this.db
      .prepare(
        `UPDATE products SET name = @name, name_search = @name_search, brand = @brand,
                             price = @price, stock = @stock, specs = @specs, updated_at = @updated_at
         WHERE id = @id`,
      )
      .run(row);
  }

  setImage(id: string, imageUrl: string, now: string) {
    this.db
      .prepare('UPDATE products SET image_url = ?, updated_at = ? WHERE id = ?')
      .run(imageUrl, now, id);
  }

  /** Orders show the image the product had when it was bought. */
  isImageInOrders(id: string, imageUrl: string): boolean {
    return (
      this.db
        .prepare('SELECT 1 FROM order_items WHERE product_id = ? AND image_url = ? LIMIT 1')
        .get(id, imageUrl) !== undefined
    );
  }

  /** Returns false, and changes nothing, when fewer than `quantity` are left. */
  takeStock(id: string, quantity: number): boolean {
    const result = this.db
      .prepare('UPDATE products SET stock = stock - ? WHERE id = ? AND stock >= ?')
      .run(quantity, id, quantity);
    return result.changes === 1;
  }

  returnStock(id: string, quantity: number) {
    this.db.prepare('UPDATE products SET stock = stock + ? WHERE id = ?').run(quantity, id);
  }

  addSold(id: string, quantity: number) {
    this.db.prepare('UPDATE products SET sold = sold + ? WHERE id = ?').run(quantity, id);
  }

  setRating(id: string, { average, count }: { average: number; count: number }) {
    this.db
      .prepare('UPDATE products SET rating = ?, rating_count = ? WHERE id = ?')
      .run(average, count, id);
  }

  /** The row stays, because order lines refer to it. */
  softDelete(id: string, now: string) {
    this.db.prepare('UPDATE products SET deleted_at = ? WHERE id = ?').run(now, id);
  }
}
