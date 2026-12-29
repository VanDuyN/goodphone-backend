import { z } from 'zod';
import { pageOf, pageQuery } from '../../lib/pagination.js';

export const reviewSchema = z.object({
  rating: z.number().int().min(1).max(5),
  comment: z.string().trim().max(500).default(''),
});

export const listReviewsSchema = z.object({
  rating: z.coerce.number().int().min(1).max(5).optional(),
  ...pageQuery,
});

export const listAllReviewsSchema = listReviewsSchema.extend({
  product: z.string().trim().min(1).max(50).optional(),
  answered: z
    .enum(['true', 'false'])
    .transform((value) => value === 'true')
    .optional(),
});

export const replySchema = z.object({ text: z.string().trim().min(1).max(500) });

export type ListAllReviewsQuery = z.infer<typeof listAllReviewsSchema>;
export type ListReviewsQuery = z.infer<typeof listReviewsSchema>;

export type ReviewInput = z.infer<typeof reviewSchema>;

// What the module answers with.

export const publishedReviewSchema = z
  .object({
    id: z.string(),
    rating: z.number().int(),
    comment: z.string(),
    authorName: z.string(),
    createdAt: z.iso.datetime(),
    updatedAt: z.iso.datetime(),
    reply: z
      .object({ text: z.string(), at: z.iso.datetime() })
      .nullable()
      .meta({ description: 'What the shop answered' }),
  })
  .meta({ id: 'Review' });

export const adminReviewSchema = publishedReviewSchema
  .extend({
    product: z.object({ id: z.string(), name: z.string(), imageUrl: z.string().nullable() }),
  })
  .meta({ id: 'AdminReview' });

/** How many customers gave 1, 2, 3, 4 and 5 stars, whatever the filter. */
export const ratingCountsSchema = z.object({
  1: z.number().int(),
  2: z.number().int(),
  3: z.number().int(),
  4: z.number().int(),
  5: z.number().int(),
});

export type RatingCounts = z.infer<typeof ratingCountsSchema>;

export const reviewPageSchema = pageOf(publishedReviewSchema).extend({
  ratingCounts: ratingCountsSchema,
});

export const myReviewSchema = z.object({
  canReview: z.boolean(),
  review: publishedReviewSchema.nullable(),
});

export type Review = z.infer<typeof publishedReviewSchema>;
export type AdminReview = z.infer<typeof adminReviewSchema>;
