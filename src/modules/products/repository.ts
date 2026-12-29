import {
  and,
  asc,
  count,
  desc,
  eq,
  gt,
  gte,
  isNotNull,
  isNull,
  lte,
  ne,
  notInArray,
  or,
  sql,
  type SQL,
} from 'drizzle-orm';
import { union } from 'drizzle-orm/sqlite-core';
import type { Queries } from '../../db/index.js';
import { orderItems, productEvents, productPhotos, products, users } from '../../db/schema.js';
import { contains, countRows } from '../../db/sql.js';
import { offsetOf, type PageRequest } from '../../lib/pagination.js';
import { toSearchText } from '../../lib/search.js';
import { MAIN_BRANDS } from './brands.js';
import type { ListProductsQuery } from './schemas.js';

export type ProductRow = typeof products.$inferSelect;
export type PhotoRow = typeof productPhotos.$inferSelect;
export type NewEvent = Omit<typeof productEvents.$inferSelect, 'id'>;
export type EventRow = NewEvent & { user_name: string | null };

/**
 * The average as if five more customers had given 3 stars, so that one happy customer does not lift
 * a phone above another that hundreds like.
 */
const weightedRating = sql`(${products.rating} * ${products.rating_count} + 15.0) / (${products.rating_count} + 5)`;

// `id` closes every order so that pages never overlap when values are equal.
const ORDER_BY: Record<ListProductsQuery['sort'], SQL> = {
  newest: desc(products.created_at),
  price_asc: asc(products.price),
  price_desc: desc(products.price),
  best_selling: desc(products.sold),
  top_rated: desc(weightedRating),
  name: asc(products.name_search),
  stock_asc: asc(products.stock),
};

function brandFilter(brand: string | undefined): SQL | undefined {
  if (!brand) return undefined;
  return brand.toLowerCase() === 'other'
    ? notInArray(products.brand, [...MAIN_BRANDS])
    : eq(products.brand, brand);
}

/** Written out instead of bound: SQLite uses a partial index only when it can see the value. */
const isHidden = (hidden: boolean): SQL =>
  hidden ? sql`${products.is_hidden} = 1` : sql`${products.is_hidden} = 0`;

/** Products that were not deleted, for admins. */
export const stored = (hidden?: boolean): SQL | undefined =>
  and(isNull(products.deleted_at), hidden === undefined ? undefined : isHidden(hidden));

/** What customers may see. Every query that shows products to them has to include this. */
export const shownToCustomers = (): SQL | undefined => stored(false);

export class ProductRepository {
  constructor(private readonly db: Queries) {}

  /** Also finds a hidden product. */
  findById(id: string): ProductRow | undefined {
    return this.db
      .select()
      .from(products)
      .where(and(eq(products.id, id), stored()))
      .get();
  }

  /** Without `hidden` the list has both the products that customers see and the hidden ones. */
  list(query: ListProductsQuery, hidden?: boolean): { rows: ProductRow[]; total: number } {
    const { q, minPrice, maxPrice, maxStock } = query;
    const filter = and(
      stored(hidden),
      q ? contains(products.name_search, toSearchText(q)) : undefined,
      brandFilter(query.brand),
      minPrice === undefined ? undefined : gte(products.price, minPrice),
      maxPrice === undefined ? undefined : lte(products.price, maxPrice),
      query.inStock === 'true' ? gt(products.stock, 0) : undefined,
      query.onSale === 'true' ? isNotNull(products.original_price) : undefined,
      maxStock === undefined ? undefined : lte(products.stock, maxStock),
    );
    const rows = this.db
      .select()
      .from(products)
      .where(filter)
      .orderBy(ORDER_BY[query.sort], products.id)
      .limit(query.limit)
      .offset(offsetOf(query))
      .all();
    return { rows, total: countRows(this.db, products, filter) };
  }

  /** Phones of the same brand first, then the nearest in price. */
  related({ id, brand, price, model }: ProductRow, limit: number): ProductRow[] {
    // The other versions are already on the screen of the product.
    const isOtherModel = model ? or(isNull(products.model), ne(products.model, model)) : undefined;
    return this.db
      .select()
      .from(products)
      .where(and(shownToCustomers(), gt(products.stock, 0), ne(products.id, id), isOtherModel))
      .orderBy(
        desc(eq(products.brand, brand)),
        asc(sql`abs(${products.price} - ${price})`),
        products.id,
      )
      .limit(limit)
      .all();
  }

  /** The product itself is one of them. Hidden ones only for admins. */
  versionsOf({ brand, model }: ProductRow, withHidden: boolean): ProductRow[] {
    if (model === null) return [];
    return this.db
      .select()
      .from(products)
      .where(
        and(
          withHidden ? isNull(products.deleted_at) : shownToCustomers(),
          eq(products.model, model),
          eq(products.brand, brand),
        ),
      )
      .orderBy(asc(products.price), products.id)
      .all();
  }

  brands(): { name: string; productCount: number }[] {
    return this.db
      .select({ name: sql<string>`MIN(${products.brand})`, productCount: count() })
      .from(products)
      .where(shownToCustomers())
      .groupBy(products.brand)
      .orderBy(products.brand)
      .all();
  }

  /** Also true for a product that was deleted. */
  existed(id: string): boolean {
    const found = this.db.select({ id: products.id }).from(products).where(eq(products.id, id));
    return found.get() !== undefined;
  }

  /** Counts deleted products too. */
  hasAny(): boolean {
    return this.db.select({ id: products.id }).from(products).limit(1).get() !== undefined;
  }

  insert(row: ProductRow) {
    this.db.insert(products).values(row).run();
  }

  /** Writes what an admin can edit. `sold` and `rating` belong to the order and review code. */
  update({ id, ...row }: ProductRow) {
    const { name, name_search, brand, price, original_price, stock, specs, is_hidden, updated_at } =
      row;
    const { model, version_name } = row;
    this.db
      .update(products)
      .set({
        name,
        name_search,
        brand,
        price,
        original_price,
        stock,
        specs,
        is_hidden,
        model,
        version_name,
        updated_at,
      })
      .where(eq(products.id, id))
      .run();
  }

  setImage(id: string, imageUrl: string, now: string) {
    this.db
      .update(products)
      .set({ image_url: imageUrl, updated_at: now })
      .where(eq(products.id, id))
      .run();
  }

  /** Orders show the image the product had when it was bought. */
  isImageInOrders(id: string, imageUrl: string): boolean {
    const line = this.db
      .select({ id: orderItems.order_id })
      .from(orderItems)
      .where(and(eq(orderItems.product_id, id), eq(orderItems.image_url, imageUrl)))
      .limit(1)
      .get();
    return line !== undefined;
  }

  listPhotos(productId: string): PhotoRow[] {
    return this.db
      .select()
      .from(productPhotos)
      .where(eq(productPhotos.product_id, productId))
      .orderBy(asc(productPhotos.added_at), asc(productPhotos.id))
      .all();
  }

  insertPhoto(photo: PhotoRow) {
    this.db.insert(productPhotos).values(photo).run();
  }

  deletePhoto(id: string) {
    this.db.delete(productPhotos).where(eq(productPhotos.id, id)).run();
  }

  /** Every photo that a product or an order shows. */
  listImagesInUse(): string[] {
    const ofProducts = this.db.select({ url: products.image_url }).from(products);
    const ofOrders = this.db.select({ url: orderItems.image_url }).from(orderItems);
    const ofGalleries = this.db.select({ url: productPhotos.url }).from(productPhotos);
    return union(ofProducts, ofOrders, ofGalleries)
      .all()
      .flatMap(({ url }) => url ?? []);
  }

  /** Returns false, and changes nothing, when fewer than `quantity` are left. */
  takeStock(id: string, quantity: number): boolean {
    const result = this.db
      .update(products)
      .set({ stock: sql`${products.stock} - ${quantity}` })
      .where(and(eq(products.id, id), gte(products.stock, quantity)))
      .run();
    return result.changes === 1;
  }

  returnStock(id: string, quantity: number) {
    this.db
      .update(products)
      .set({ stock: sql`${products.stock} + ${quantity}` })
      .where(eq(products.id, id))
      .run();
  }

  addSold(id: string, quantity: number) {
    this.db
      .update(products)
      .set({ sold: sql`${products.sold} + ${quantity}` })
      .where(eq(products.id, id))
      .run();
  }

  setRating(id: string, { average, count }: { average: number; count: number }) {
    this.db
      .update(products)
      .set({ rating: average, rating_count: count })
      .where(eq(products.id, id))
      .run();
  }

  addEvent(event: NewEvent) {
    this.db.insert(productEvents).values(event).run();
  }

  /** Newest first. */
  listEvents(productId: string, page: PageRequest): { rows: EventRow[]; total: number } {
    const filter = eq(productEvents.product_id, productId);
    const rows = this.db
      .select({
        product_id: productEvents.product_id,
        user_id: productEvents.user_id,
        action: productEvents.action,
        changes: productEvents.changes,
        created_at: productEvents.created_at,
        user_name: sql<string | null>`${users.first_name} || ' ' || ${users.last_name}`,
      })
      .from(productEvents)
      .leftJoin(users, eq(users.id, productEvents.user_id))
      .where(filter)
      .orderBy(desc(productEvents.id))
      .limit(page.limit)
      .offset(offsetOf(page))
      .all();
    return { rows, total: countRows(this.db, productEvents, filter) };
  }

  /** The row stays, because order lines refer to it. */
  softDelete(id: string, now: string) {
    this.db.update(products).set({ deleted_at: now }).where(eq(products.id, id)).run();
  }
}
