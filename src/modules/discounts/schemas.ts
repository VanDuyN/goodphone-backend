import { z } from 'zod';
import { pageQuery } from '../../lib/pagination.js';
import { daySchema } from '../../lib/vietnam-time.js';

export const DISCOUNT_KINDS = ['percent', 'amount'] as const;

const dong = z.number().int().min(1).max(1_000_000_000);

/** What a customer types: capitals or not, it is the same code. */
export const discountCodeSchema = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[A-Z0-9-]{3,20}$/, 'Must be 3 to 20 letters, digits or dashes');

const limits = {
  /** The most a percentage may take off. */
  maxAmount: dong.nullable(),
  minSubtotal: z.number().int().min(0).max(1_000_000_000),
  startsOn: daySchema.nullable(),
  endsOn: daySchema.nullable(),
  maxUses: z.number().int().min(1).max(1_000_000).nullable(),
  /** One order per account; a guest cannot use the code. */
  oncePerCustomer: z.boolean(),
  isActive: z.boolean(),
};

export const createDiscountSchema = z
  .object({
    code: discountCodeSchema,
    kind: z.enum(DISCOUNT_KINDS),
    value: dong,
    maxAmount: limits.maxAmount.default(null),
    minSubtotal: limits.minSubtotal.default(0),
    startsOn: limits.startsOn.default(null),
    endsOn: limits.endsOn.default(null),
    maxUses: limits.maxUses.default(null),
    oncePerCustomer: limits.oncePerCustomer.default(false),
    isActive: limits.isActive.default(true),
  })
  .refine(({ kind, value }) => kind === 'amount' || value <= 100, {
    message: 'A percentage is at most 100',
    path: ['value'],
  });

/** What a code is worth stays as it was announced; only its limits can change. */
export const updateDiscountSchema = z
  .object(limits)
  .partial()
  .refine((body) => Object.keys(body).length > 0, { message: 'Send at least one field' });

export const listDiscountsSchema = z.object({
  isActive: z
    .enum(['true', 'false'])
    .transform((value) => value === 'true')
    .optional(),
  ...pageQuery,
});

export type CreateDiscountInput = z.infer<typeof createDiscountSchema>;
export type UpdateDiscountInput = z.infer<typeof updateDiscountSchema>;
export type ListDiscountsQuery = z.infer<typeof listDiscountsSchema>;

// What the module answers with.

export const discountSchema = z
  .object({
    code: z.string(),
    kind: z.enum(DISCOUNT_KINDS),
    value: z.number().int(),
    ...limits,
    timesUsed: z.number().int(),
    createdAt: z.iso.datetime(),
  })
  .meta({ id: 'Discount' });

export type Discount = z.infer<typeof discountSchema>;
