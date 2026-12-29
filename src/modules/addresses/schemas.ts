import { z } from 'zod';

const line = z.string().trim().min(1).max(100);

/** The only city the shop delivers to today. */
const DEFAULT_CITY = 'TP. Hồ Chí Minh';

export const placeSchema = z.object({
  street: line,
  ward: line,
  district: line,
  city: line.default(DEFAULT_CITY),
});

export const createAddressSchema = placeSchema.extend({
  label: z.string().trim().min(1).max(30).default('Home'),
  isDefault: z.boolean().default(false),
});

export const updateAddressSchema = z
  .object({
    street: line,
    ward: line,
    district: line,
    city: line,
    label: z.string().trim().min(1).max(30),
    isDefault: z.literal(true, 'Make another address the default instead'),
  })
  .partial()
  .refine((body) => Object.values(body).some((value) => value !== undefined), {
    message: 'Send at least one field to change',
  });

export type Place = z.infer<typeof placeSchema>;
export type CreateAddressInput = z.infer<typeof createAddressSchema>;
export type UpdateAddressInput = z.infer<typeof updateAddressSchema>;

// What the module answers with.

export const addressSchema = z
  .object({
    id: z.string(),
    label: z.string(),
    street: z.string(),
    ward: z.string(),
    district: z.string(),
    city: z.string(),
    isDefault: z.boolean(),
  })
  .meta({ id: 'Address' });

export const addressListSchema = z.object({ items: z.array(addressSchema) });

export type Address = z.infer<typeof addressSchema>;
