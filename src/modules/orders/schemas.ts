import { z } from 'zod';
import { pageQuery } from '../../lib/pagination.js';
import { phoneSchema } from '../../lib/phone.js';
import { placeSchema } from '../addresses/schemas.js';
import { daySchema } from '../../lib/vietnam-time.js';
import { ORDER_STATUSES } from './status.js';

const productId = z.string().min(1).max(100);
const isUnique = (ids: string[]) => new Set(ids).size === ids.length;

const purchase = {
  items: z
    .array(z.object({ productId, quantity: z.number().int().min(1).max(1_000_000) }))
    .min(1)
    .max(50)
    .refine((items) => isUnique(items.map((item) => item.productId)), {
      message: 'A product may appear only once',
    })
    .optional(),
  cartProductIds: z
    .array(productId)
    .min(1)
    .max(200)
    .refine(isUnique, { message: 'A product may appear only once' })
    .optional(),
};

const hasOneSource = (body: { items?: unknown; cartProductIds?: unknown }) =>
  (body.items === undefined) !== (body.cartProductIds === undefined);
const oneSource = { message: 'Send either items or cartProductIds', path: ['items'] };

export const quoteSchema = z.object(purchase).refine(hasOneSource, oneSource);

export const createOrderSchema = z
  .object({
    ...purchase,
    recipientName: z.string().trim().min(1).max(100),
    phone: phoneSchema,
    shippingAddress: placeSchema,
    note: z.string().trim().max(500).default(''),
    paymentMethod: z.enum(['cod', 'mock_card']).default('cod'),
    saveAddress: z.boolean().default(false),
    expectedTotal: z.number().int().optional(),
  })
  .refine(hasOneSource, oneSource);

/** The `Idempotency-Key` header: any text the app makes up once per checkout, such as a UUID. */
export const orderHeadersSchema = z.object({
  'Idempotency-Key': z.string().trim().min(8).max(100).optional(),
});

export const cancelOrderSchema = z.object({ reason: z.string().trim().min(10).max(500) });

export const lookupOrderSchema = z.object({
  code: z.string().trim().toUpperCase().min(1).max(20),
  phone: phoneSchema,
});

export const listOrdersSchema = z.object({
  status: z.enum(ORDER_STATUSES).optional(),
  group: z.enum(['active', 'completed', 'cancelled']).optional(),
  ...pageQuery,
});

export const listAllOrdersSchema = listOrdersSchema.extend({
  q: z.string().trim().max(100).optional(),
  /** `guest`, `registered`, or the id of one customer. */
  customer: z.string().trim().min(1).max(50).optional(),
  from: daySchema.optional(),
  to: daySchema.optional(),
  sort: z.enum(['newest', 'oldest', 'highest_total']).default('newest'),
});

export const advanceOrderSchema = z.object({ from: z.enum(ORDER_STATUSES) });

export type Purchase = z.infer<typeof quoteSchema>;
export type CreateOrderInput = z.infer<typeof createOrderSchema>;
export type LookupOrderInput = z.infer<typeof lookupOrderSchema>;
export type ListOrdersQuery = z.infer<typeof listOrdersSchema>;
export type ListAllOrdersQuery = z.infer<typeof listAllOrdersSchema>;
