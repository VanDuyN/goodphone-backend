import { z } from 'zod';
import { productSummarySchema } from '../products/index.js';

// The limit of 10 is checked by the service, which answers QUANTITY_LIMIT.
const quantity = z.number().int().min(1).max(1_000_000);

export const addCartItemSchema = z.object({ productId: z.string().min(1).max(100), quantity });
export const setCartItemSchema = z.object({ quantity });

export type AddCartItemInput = z.infer<typeof addCartItemSchema>;

// What the module answers with.

export const lineSchema = z
  .object({
    product: productSummarySchema,
    quantity: z.number().int(),
    lineTotal: z.number().int(),
    available: z.boolean().meta({ description: 'Whether the stock covers the quantity' }),
  })
  .meta({ id: 'Line' });

export const cartSchema = z
  .object({
    items: z.array(lineSchema),
    totalQuantity: z.number().int(),
    subtotal: z.number().int(),
  })
  .meta({ id: 'Cart' });

export type Line = z.infer<typeof lineSchema>;
export type Cart = z.infer<typeof cartSchema>;
