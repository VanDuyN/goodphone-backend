import { z } from 'zod';
import { pageQuery } from '../../lib/pagination.js';

export const listCustomersSchema = z.object({
  q: z.string().trim().max(100).optional(),
  sort: z.enum(['newest', 'top_spending']).default('newest'),
  ...pageQuery,
});

export type ListCustomersQuery = z.infer<typeof listCustomersSchema>;
