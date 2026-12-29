import { z } from 'zod';
import { discountCodeSchema } from '../discounts/index.js';
import { lineSchema } from '../cart/index.js';
import { pageQuery } from '../../lib/pagination.js';
import { phoneSchema } from '../../lib/phone.js';
import { placeSchema } from '../addresses/index.js';
import { daySchema } from '../../lib/vietnam-time.js';
import { RETURN_STATUSES } from './return-rules.js';
import { ORDER_ACTIONS, ORDER_STATUSES } from './status.js';

export const PAYMENT_METHODS = ['cod', 'mock_card'] as const;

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
  discountCode: discountCodeSchema.optional(),
};

const hasOneSource = (body: { items?: unknown; cartProductIds?: unknown }) =>
  (body.items === undefined) !== (body.cartProductIds === undefined);
const oneSource = { message: 'Send either items or cartProductIds', path: ['items'] };

export const quoteSchema = z.object(purchase).refine(hasOneSource, oneSource);

const delivery = {
  recipientName: z.string().trim().min(1).max(100),
  phone: phoneSchema,
  shippingAddress: placeSchema,
};
const note = z.string().trim().max(500);

export const createOrderSchema = z
  .object({
    ...purchase,
    ...delivery,
    note: note.default(''),
    paymentMethod: z.enum(PAYMENT_METHODS).default('cod'),
    saveAddress: z.boolean().default(false),
    expectedTotal: z.number().int().optional(),
  })
  .refine(hasOneSource, oneSource);

/** The `Idempotency-Key` header: any text the app makes up once per checkout, such as a UUID. */
export const orderHeadersSchema = z.object({
  'Idempotency-Key': z.string().trim().min(8).max(100).optional(),
});

export const changeDeliverySchema = z
  .object({ ...delivery, note })
  .partial()
  .refine((body) => Object.values(body).some((value) => value !== undefined), {
    message: 'Send at least one field to change',
  });

export const cancelOrderSchema = z.object({ reason: z.string().trim().min(10).max(500) });

export const lookupOrderSchema = z.object({
  code: z.string().trim().toUpperCase().min(1).max(20),
  phone: phoneSchema,
});

export const cancelByLookupSchema = lookupOrderSchema.extend(cancelOrderSchema.shape);

export const requestReturnSchema = cancelOrderSchema;
export const rejectReturnSchema = cancelOrderSchema;
export const refundReturnSchema = z.object({ restock: z.boolean() });

export const listOrdersSchema = z.object({
  status: z.enum(ORDER_STATUSES).optional(),
  group: z.enum(['active', 'completed', 'cancelled']).optional(),
  ...pageQuery,
});

export const listAllOrdersSchema = listOrdersSchema.extend({
  q: z.string().trim().max(100).optional(),
  /** `guest`, `registered`, or the id of one customer. */
  customer: z.string().trim().min(1).max(50).optional(),
  returnStatus: z.enum(RETURN_STATUSES).optional(),
  from: daySchema.optional(),
  to: daySchema.optional(),
  sort: z.enum(['newest', 'oldest', 'highest_total']).default('newest'),
});

export const exportOrdersSchema = listAllOrdersSchema.omit({ page: true, limit: true });

export const advanceOrderSchema = z.object({ from: z.enum(ORDER_STATUSES) });

export type Purchase = z.infer<typeof quoteSchema>;
export type CreateOrderInput = z.infer<typeof createOrderSchema>;
export type ChangeDeliveryInput = z.infer<typeof changeDeliverySchema>;
export type LookupOrderInput = z.infer<typeof lookupOrderSchema>;
export type CancelByLookupInput = z.infer<typeof cancelByLookupSchema>;
export type ListOrdersQuery = z.infer<typeof listOrdersSchema>;
export type ListAllOrdersQuery = z.infer<typeof listAllOrdersSchema>;
export type ExportOrdersQuery = z.infer<typeof exportOrdersSchema>;

// What the module answers with.

const money = {
  subtotal: z.number().int(),
  discountCode: z.string().nullable(),
  discount: z.number().int(),
  shippingFee: z.number().int(),
  total: z.number().int(),
};
const moment = z.iso.datetime().nullable();

export const quoteResultSchema = z
  .object({ items: z.array(lineSchema), ...money })
  .meta({ id: 'Quote' });

export const orderSummarySchema = z
  .object({
    id: z.string(),
    code: z.string(),
    isGuest: z.boolean(),
    status: z.enum(ORDER_STATUSES),
    cancelledBy: z.enum(['customer', 'admin']).nullable(),
    cancelReason: z.string().nullable(),
    recipientName: z.string(),
    phone: z.string(),
    itemCount: z.number().int(),
    ...money,
    payment: z.object({
      method: z.enum(PAYMENT_METHODS),
      status: z.enum(['unpaid', 'paid', 'refunded']),
      reference: z.string().nullable(),
    }),
    allowedActions: z.array(z.enum(ORDER_ACTIONS)),
    return: z
      .object({
        status: z.enum(RETURN_STATUSES),
        reason: z.string(),
        answer: z.string().nullable(),
        requestedAt: z.iso.datetime(),
        decidedAt: moment,
        refundedAt: moment,
      })
      .nullable()
      .meta({ description: 'Null when nobody asked to send the order back' }),
    createdAt: z.iso.datetime(),
    confirmedAt: moment,
    shippedAt: moment,
    deliveredAt: moment,
    completedAt: moment,
    cancelledAt: moment,
  })
  .meta({ id: 'OrderSummary' });

const details = {
  shippingAddress: z.object({
    street: z.string(),
    ward: z.string(),
    district: z.string(),
    city: z.string(),
  }),
  note: z.string(),
  items: z.array(
    z.object({
      productId: z.string().nullable(),
      name: z.string(),
      imageUrl: z.string().nullable(),
      unitPrice: z.number().int(),
      quantity: z.number().int(),
      lineTotal: z.number().int(),
    }),
  ),
};

const adminFields = {
  customer: z
    .object({
      id: z.string(),
      email: z.string().nullable(),
      firstName: z.string().nullable(),
      lastName: z.string().nullable(),
    })
    .nullable()
    .meta({ description: 'Null on guest orders and closed accounts' }),
  nextStatus: z.enum(ORDER_STATUSES).nullable(),
};

export const orderSchema = orderSummarySchema.extend(details).meta({ id: 'Order' });

export const adminOrderSummarySchema = orderSummarySchema
  .extend(adminFields)
  .meta({ id: 'AdminOrderSummary' });

export const adminOrderSchema = adminOrderSummarySchema
  .extend({
    ...details,
    deliveryChange: z
      .object({ at: z.iso.datetime(), by: z.enum(['customer', 'admin']) })
      .nullable()
      .meta({ description: 'The last correction of recipient, phone, address or note' }),
    history: z.array(
      z.object({
        status: z.enum(ORDER_STATUSES),
        at: z.iso.datetime(),
        by: z.enum(['customer', 'guest', 'admin']).nullable(),
        name: z.string().nullable(),
      }),
    ),
  })
  .meta({ id: 'AdminOrder' });

export type Quote = z.infer<typeof quoteResultSchema>;
export type OrderSummary = z.infer<typeof orderSummarySchema>;
export type Order = z.infer<typeof orderSchema>;
export type AdminOrder = z.infer<typeof adminOrderSchema>;
