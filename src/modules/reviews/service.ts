import { randomUUID } from 'node:crypto';
import type { Transact } from '../../db/index.js';
import { ApiError, notFound } from '../../lib/errors.js';
import { toPage } from '../../lib/pagination.js';
import type { ProductService } from '../products/index.js';
import { toReview } from './presenter.js';
import type { ReviewRepository } from './repository.js';
import type { ListReviewsQuery, ReviewInput } from './schemas.js';

export class ReviewService {
  constructor(
    private readonly reviews: ReviewRepository,
    private readonly products: ProductService,
    private readonly transact: Transact,
  ) {}

  list(productId: string, query: ListReviewsQuery) {
    this.products.require(productId);
    const { rows, total } = this.reviews.list(productId, query);
    return {
      ...toPage(rows.map(toReview), total, query),
      ratingCounts: this.reviews.countRatings(productId),
    };
  }

  mine(productId: string, userId: string) {
    this.products.require(productId);
    const row = this.reviews.findByUser(productId, userId);
    return {
      canReview: this.reviews.hasBought(productId, userId),
      review: row ? toReview(row) : null,
    };
  }

  save(productId: string, userId: string, input: ReviewInput) {
    this.products.require(productId);
    if (!this.reviews.hasBought(productId, userId)) {
      throw new ApiError(
        403,
        'NOT_PURCHASED',
        'Only customers who received this phone can rate it',
      );
    }
    const now = new Date().toISOString();
    this.transact(() => {
      this.reviews.save({
        id: randomUUID(),
        product_id: productId,
        user_id: userId,
        rating: input.rating,
        comment: input.comment,
        created_at: now,
        updated_at: now,
      });
      this.refreshAverage(productId);
    });
    return this.mine(productId, userId).review;
  }

  removeMine(productId: string, userId: string) {
    this.products.require(productId);
    this.transact(() => {
      this.reviews.deleteByUser(productId, userId);
      this.refreshAverage(productId);
    });
  }

  /** Removes everything a customer wrote. */
  removeAllOf(userId: string) {
    this.transact(() => {
      for (const productId of this.reviews.deleteAllByUser(userId)) this.refreshAverage(productId);
    });
  }

  removeAny(id: string) {
    this.transact(() => {
      const productId = this.reviews.deleteById(id);
      if (!productId) throw notFound('Review');
      this.refreshAverage(productId);
    });
  }

  /** The product carries its average, so that lists can show it without counting reviews. */
  private refreshAverage(productId: string) {
    this.products.setRating(productId, this.reviews.averageOf(productId));
  }
}
