import { z } from 'zod';
import { pageQuery } from '../../lib/pagination.js';

export const reviewSchema = z.object({
  rating: z.number().int().min(1).max(5),
  comment: z.string().trim().max(500).default(''),
});

export const listReviewsSchema = z.object(pageQuery);

export type ReviewInput = z.infer<typeof reviewSchema>;
