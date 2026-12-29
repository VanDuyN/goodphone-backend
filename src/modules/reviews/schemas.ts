import { z } from 'zod';
import { pageQuery } from '../../lib/pagination.js';

export const reviewSchema = z.object({
  rating: z.number().int().min(1).max(5),
  comment: z.string().trim().max(500).default(''),
});

export const listReviewsSchema = z.object(pageQuery);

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
  })
  .meta({ id: 'Review' });

export const myReviewSchema = z.object({
  canReview: z.boolean(),
  review: publishedReviewSchema.nullable(),
});

export type Review = z.infer<typeof publishedReviewSchema>;
