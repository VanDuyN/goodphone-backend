import { randomUUID } from 'node:crypto';
import type { Db } from '../../db/index.js';
import { ApiError, notFound } from '../../lib/errors.js';
import { toPage, type PageRequest } from '../../lib/pagination.js';
import { ProductRepository } from '../products/repository.js';
import { ReviewRepository, type ReviewWithAuthor } from './repository.js';
import type { ReviewInput } from './schemas.js';

/** Reviews are public, so the family name is cut to its first letter: "An N." */
function toAuthorName({ first_name, last_name }: ReviewWithAuthor) {
  const [initial = ''] = last_name;
  return `${first_name} ${initial.toUpperCase()}.`;
}

function toReview(row: ReviewWithAuthor) {
  return {
    id: row.id,
    rating: row.rating,
    comment: row.comment,
    authorName: toAuthorName(row),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export class ReviewService {
  private readonly reviews: ReviewRepository;
  private readonly products: ProductRepository;

  constructor(db: Db) {
    this.reviews = new ReviewRepository(db);
    this.products = new ProductRepository(db);
  }

  list(productId: string, page: PageRequest) {
    this.requireProduct(productId);
    const { rows, total } = this.reviews.list(productId, page);
    return toPage(rows.map(toReview), total, page);
  }

  mine(productId: string, userId: string) {
    this.requireProduct(productId);
    const row = this.reviews.findByUser(productId, userId);
    return {
      canReview: this.reviews.hasBought(productId, userId),
      review: row ? toReview(row) : null,
    };
  }

  save(productId: string, userId: string, input: ReviewInput) {
    this.requireProduct(productId);
    if (!this.reviews.hasBought(productId, userId)) {
      throw new ApiError(
        403,
        'NOT_PURCHASED',
        'Only customers who received this phone can rate it',
      );
    }
    const now = new Date().toISOString();
    this.reviews.save({
      id: randomUUID(),
      product_id: productId,
      user_id: userId,
      rating: input.rating,
      comment: input.comment,
      created_at: now,
      updated_at: now,
    });
    return this.mine(productId, userId).review;
  }

  removeMine(productId: string, userId: string) {
    this.requireProduct(productId);
    this.reviews.deleteByUser(productId, userId);
  }

  removeAny(id: string) {
    if (!this.reviews.deleteById(id)) throw notFound('Review');
  }

  private requireProduct(id: string) {
    if (!this.products.findById(id)) throw notFound('Product');
  }
}
