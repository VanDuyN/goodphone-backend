import { z } from 'zod';
import { pageQuery } from '../../lib/pagination.js';

export const listCustomersSchema = z.object({
  q: z.string().trim().max(100).optional(),
  sort: z.enum(['newest', 'top_spending']).default('newest'),
  isBlocked: z
    .enum(['true', 'false'])
    .transform((value) => value === 'true')
    .optional(),
  ...pageQuery,
});

export type ListCustomersQuery = z.infer<typeof listCustomersSchema>;

// What the module answers with.

export const customerSchema = z
  .object({
    id: z.string(),
    email: z.string(),
    firstName: z.string(),
    lastName: z.string(),
    phone: z.string(),
    createdAt: z.iso.datetime(),
    orderCount: z.number().int(),
    totalSpent: z.number().int(),
    isBlocked: z.boolean(),
  })
  .meta({ id: 'Customer' });

export type Customer = z.infer<typeof customerSchema>;
