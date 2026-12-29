import { z } from 'zod';
import { pageQuery } from '../../lib/pagination.js';

export const SPEC_FIELDS = [
  'screenSize',
  'screenTechnology',
  'screenFeature',
  'rearCamera',
  'rearVideo',
  'frontCamera',
  'frontVideo',
  'chipset',
  'ram',
  'rom',
  'battery',
  'charger',
  'operatingSystem',
  'network',
  'wifi',
  'bluetooth',
  'gps',
  'waterproof',
  'audio',
] as const;

export type SpecField = (typeof SPEC_FIELDS)[number];
export type Specs = Record<SpecField, string>;

const specValue = z.string().trim().max(300).optional();
const specsSchema = z.object(
  Object.fromEntries(SPEC_FIELDS.map((field) => [field, specValue])) as Record<
    SpecField,
    typeof specValue
  >,
);

const fields = {
  name: z.string().trim().min(1).max(150),
  brand: z.string().trim().min(1).max(50),
  price: z.number().int().min(1).max(1_000_000_000),
  stock: z.number().int().min(0).max(100_000),
  specs: specsSchema.optional(),
};

export const createProductSchema = z.object(fields);

export const updateProductSchema = z
  .object({ ...fields, expectedStock: fields.stock })
  .partial()
  .refine(
    (body) =>
      Object.entries(body).some(([key, value]) => key !== 'expectedStock' && value !== undefined),
    { message: 'Send at least one field to change' },
  )
  .refine((body) => body.expectedStock === undefined || body.stock !== undefined, {
    path: ['expectedStock'],
    message: 'Only goes together with stock',
  });

const priceFilter = z.coerce.number().int().min(0).optional();

export const listProductsSchema = z.object({
  q: z.string().trim().max(150).optional(),
  brand: z.string().trim().max(50).optional(),
  minPrice: priceFilter,
  maxPrice: priceFilter,
  inStock: z.enum(['true', 'false']).optional(),
  maxStock: z.coerce.number().int().min(0).optional(),
  sort: z
    .enum(['newest', 'price_asc', 'price_desc', 'best_selling', 'name', 'stock_asc'])
    .default('newest'),
  ...pageQuery,
});

export const homeSchema = z.object({
  limit: z.coerce.number().int().min(1).max(20).default(10),
});

export type CreateProductInput = z.infer<typeof createProductSchema>;
export type UpdateProductInput = z.infer<typeof updateProductSchema>;
export type ListProductsQuery = z.infer<typeof listProductsSchema>;
