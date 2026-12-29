import { and, desc, eq, gt, isNull } from 'drizzle-orm';
import type { Queries } from '../../db/index.js';
import { products, stockAlerts, users } from '../../db/schema.js';
import { shownToCustomers } from '../products/index.js';

export interface DueAlert {
  userId: string;
  productId: string;
  email: string;
  firstName: string;
  productName: string;
}

const ofProduct = eq(products.id, stockAlerts.product_id);

export class StockAlertRepository {
  constructor(private readonly db: Queries) {}

  productIds(userId: string): string[] {
    return this.db
      .select({ id: products.id })
      .from(stockAlerts)
      .innerJoin(products, ofProduct)
      .where(and(eq(stockAlerts.user_id, userId), shownToCustomers()))
      .orderBy(desc(stockAlerts.added_at), products.id)
      .all()
      .map((row) => row.id);
  }

  add(userId: string, productId: string, now: string) {
    this.db
      .insert(stockAlerts)
      .values({ user_id: userId, product_id: productId, added_at: now })
      .onConflictDoNothing()
      .run();
  }

  remove(userId: string, productId: string) {
    this.db
      .delete(stockAlerts)
      .where(and(eq(stockAlerts.user_id, userId), eq(stockAlerts.product_id, productId)))
      .run();
  }

  /** The alerts of phones that can be bought again, for customers who can sign in to do so. */
  due(): DueAlert[] {
    return this.db
      .select({
        userId: users.id,
        productId: products.id,
        email: users.email,
        firstName: users.first_name,
        productName: products.name,
      })
      .from(stockAlerts)
      .innerJoin(products, ofProduct)
      .innerJoin(users, eq(users.id, stockAlerts.user_id))
      .where(and(shownToCustomers(), gt(products.stock, 0), isNull(users.blocked_at)))
      .all();
  }
}
