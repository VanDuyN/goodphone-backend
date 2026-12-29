import { z } from 'zod';

// The limit of 10 is checked by the service, which answers QUANTITY_LIMIT.
const quantity = z.number().int().min(1).max(1_000_000);

export const addCartItemSchema = z.object({ productId: z.string().min(1).max(100), quantity });
export const setCartItemSchema = z.object({ quantity });

export type AddCartItemInput = z.infer<typeof addCartItemSchema>;
