import { and, count, desc, eq, getTableColumns } from 'drizzle-orm';
import type { Queries } from '../../db/index.js';
import { favourites, products } from '../../db/schema.js';
import { offsetOf, type PageRequest } from '../../lib/pagination.js';
import { shownToCustomers, type ProductRow } from '../products/index.js';

const ofProduct = eq(products.id, favourites.product_id);
// Deleted and hidden products stay in the table but are not shown.
const shownTo = (userId: string) => and(eq(favourites.user_id, userId), shownToCustomers());

export class FavouriteRepository {
  constructor(private readonly db: Queries) {}

  list(userId: string, page: PageRequest): { rows: ProductRow[]; total: number } {
    const rows = this.db
      .select(getTableColumns(products))
      .from(favourites)
      .innerJoin(products, ofProduct)
      .where(shownTo(userId))
      .orderBy(desc(favourites.added_at), products.id)
      .limit(page.limit)
      .offset(offsetOf(page))
      .all();
    const counted = this.db
      .select({ total: count() })
      .from(favourites)
      .innerJoin(products, ofProduct)
      .where(shownTo(userId))
      .get();
    return { rows, total: counted?.total ?? 0 };
  }

  productIds(userId: string): string[] {
    return this.db
      .select({ id: products.id })
      .from(favourites)
      .innerJoin(products, ofProduct)
      .where(shownTo(userId))
      .orderBy(desc(favourites.added_at), products.id)
      .all()
      .map((row) => row.id);
  }

  add(userId: string, productId: string, now: string) {
    this.db
      .insert(favourites)
      .values({ user_id: userId, product_id: productId, added_at: now })
      .onConflictDoNothing()
      .run();
  }

  remove(userId: string, productId: string) {
    this.db
      .delete(favourites)
      .where(and(eq(favourites.user_id, userId), eq(favourites.product_id, productId)))
      .run();
  }
}
