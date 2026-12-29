import {
  and,
  count,
  desc,
  eq,
  getTableColumns,
  gte,
  isNull,
  lt,
  or,
  sql,
  type SQL,
} from 'drizzle-orm';
import type { Queries } from '../../db/index.js';
import { orderItems, orders, products, reviews, users } from '../../db/schema.js';
import { countRows } from '../../db/sql.js';
import { offsetOf } from '../../lib/pagination.js';
import type { ListAllReviewsQuery, ListReviewsQuery, RatingCounts } from './schemas.js';

export type ReviewRow = typeof reviews.$inferSelect;

export interface ReviewWithAuthor extends ReviewRow {
  first_name: string;
  last_name: string;
}

export interface ReviewWithProduct extends ReviewWithAuthor {
  product_name: string;
  product_image_url: string | null;
}

/** A review that was changed after the reply is waiting for an answer again. */
const answeredFilter = (answered: boolean): SQL | undefined =>
  answered
    ? gte(reviews.replied_at, reviews.updated_at)
    : or(isNull(reviews.replied_at), lt(reviews.replied_at, reviews.updated_at));

const reviewOf = (productId: string, userId: string) =>
  and(eq(reviews.product_id, productId), eq(reviews.user_id, userId));

export class ReviewRepository {
  constructor(private readonly db: Queries) {}

  list(productId: string, query: ListReviewsQuery): { rows: ReviewWithAuthor[]; total: number } {
    const filter = and(
      eq(reviews.product_id, productId),
      query.rating ? eq(reviews.rating, query.rating) : undefined,
    );
    const rows = this.withAuthor()
      .where(filter)
      .orderBy(desc(reviews.created_at), reviews.id)
      .limit(query.limit)
      .offset(offsetOf(query))
      .all();
    return { rows, total: countRows(this.db, reviews, filter) };
  }

  /** The reviews of every product that the shop still has. */
  listAll({ product, rating, answered, ...page }: ListAllReviewsQuery) {
    const filter = and(
      isNull(products.deleted_at),
      product ? eq(reviews.product_id, product) : undefined,
      rating ? eq(reviews.rating, rating) : undefined,
      answered === undefined ? undefined : answeredFilter(answered),
    );
    const rows = this.withProduct()
      .where(filter)
      .orderBy(desc(reviews.created_at), reviews.id)
      .limit(page.limit)
      .offset(offsetOf(page))
      .all();
    const counted = this.db
      .select({ total: count() })
      .from(reviews)
      .innerJoin(products, eq(products.id, reviews.product_id))
      .where(filter)
      .get();
    return { rows, total: counted?.total ?? 0 };
  }

  findWithProduct(id: string): ReviewWithProduct | undefined {
    return this.withProduct().where(eq(reviews.id, id)).get();
  }

  /** Returns false when there is no such review. */
  setReply(id: string, reply: string | null, now: string | null): boolean {
    const { changes } = this.db
      .update(reviews)
      .set({ reply, replied_at: now })
      .where(eq(reviews.id, id))
      .run();
    return changes === 1;
  }

  countRatings(productId: string): RatingCounts {
    const rows = this.db
      .select({ rating: reviews.rating, count: count() })
      .from(reviews)
      .where(eq(reviews.product_id, productId))
      .groupBy(reviews.rating)
      .all();
    const counts: RatingCounts = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
    for (const row of rows) counts[row.rating as keyof RatingCounts] = row.count;
    return counts;
  }

  findByUser(productId: string, userId: string): ReviewWithAuthor | undefined {
    return this.withAuthor().where(reviewOf(productId, userId)).get();
  }

  /** Whether the customer has a finished order with this product in it. */
  hasBought(productId: string, userId: string): boolean {
    const line = this.db
      .select({ id: orders.id })
      .from(orderItems)
      .innerJoin(orders, eq(orders.id, orderItems.order_id))
      .where(
        and(
          eq(orderItems.product_id, productId),
          eq(orders.user_id, userId),
          eq(orders.status, 'completed'),
        ),
      )
      .limit(1)
      .get();
    return line !== undefined;
  }

  /** Writes the review, or replaces the one this customer wrote before. */
  save(row: ReviewRow) {
    const { rating, comment, updated_at } = row;
    this.db
      .insert(reviews)
      .values(row)
      .onConflictDoUpdate({
        target: [reviews.product_id, reviews.user_id],
        set: { rating, comment, updated_at },
      })
      .run();
  }

  deleteByUser(productId: string, userId: string) {
    this.db.delete(reviews).where(reviewOf(productId, userId)).run();
  }

  /** Returns the products that lost a review. */
  deleteAllByUser(userId: string): string[] {
    return this.db
      .delete(reviews)
      .where(eq(reviews.user_id, userId))
      .returning({ product_id: reviews.product_id })
      .all()
      .map((row) => row.product_id);
  }

  /** Returns the product the review was about, or undefined when there is no such review. */
  deleteById(id: string): string | undefined {
    const [deleted] = this.db
      .delete(reviews)
      .where(eq(reviews.id, id))
      .returning({ product_id: reviews.product_id })
      .all();
    return deleted?.product_id;
  }

  averageOf(productId: string): { average: number; count: number } {
    const row = this.db
      .select({ average: sql<number>`COALESCE(AVG(${reviews.rating}), 0)`, count: count() })
      .from(reviews)
      .where(eq(reviews.product_id, productId))
      .get();
    return row ?? { average: 0, count: 0 };
  }

  private withProduct() {
    return this.db
      .select({
        ...getTableColumns(reviews),
        first_name: users.first_name,
        last_name: users.last_name,
        product_name: products.name,
        product_image_url: products.image_url,
      })
      .from(reviews)
      .innerJoin(users, eq(users.id, reviews.user_id))
      .innerJoin(products, eq(products.id, reviews.product_id));
  }

  private withAuthor() {
    return this.db
      .select({
        ...getTableColumns(reviews),
        first_name: users.first_name,
        last_name: users.last_name,
      })
      .from(reviews)
      .innerJoin(users, eq(users.id, reviews.user_id));
  }
}
