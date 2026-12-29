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

const price = z.number().int().min(1).max(1_000_000_000);

const fields = {
  name: z.string().trim().min(1).max(150),
  brand: z.string().trim().min(1).max(50),
  price,
  originalPrice: price.nullish(),
  stock: z.number().int().min(0).max(100_000),
  isHidden: z.boolean().optional(),
  model: z.string().trim().min(1).max(100).nullish(),
  versionName: z.string().trim().min(1).max(60).nullish(),
  specs: specsSchema.optional(),
};

/** Both prices in one request have to make a sale; one alone is checked against the stored one. */
const isSale = (body: { price?: number | undefined; originalPrice?: number | null | undefined }) =>
  body.price === undefined || !body.originalPrice || body.originalPrice > body.price;
const notASale = { path: ['originalPrice'], message: 'Must be higher than price' };

export const createProductSchema = z.object(fields).refine(isSale, notASale);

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
  })
  .refine(isSale, notASale);

// An empty field of a filter form is no filter. Read as a number it would be 0.
const numberFilter = z.preprocess(
  (value) => (value === '' ? undefined : value),
  z.coerce.number().int().min(0).optional(),
);

export const listProductsSchema = z.object({
  q: z.string().trim().max(150).optional(),
  brand: z.string().trim().max(50).optional(),
  minPrice: numberFilter,
  maxPrice: numberFilter,
  inStock: z.enum(['true', 'false']).optional(),
  onSale: z.enum(['true', 'false']).optional(),
  maxStock: numberFilter,
  sort: z
    .enum(['newest', 'price_asc', 'price_desc', 'best_selling', 'top_rated', 'name', 'stock_asc'])
    .default('newest'),
  ...pageQuery,
});

export const listAllProductsSchema = listProductsSchema.extend({
  isHidden: z
    .enum(['true', 'false'])
    .transform((value) => value === 'true')
    .optional(),
});

/** How long a row of products is. */
export const rowSchema = z.object({
  limit: z.coerce.number().int().min(1).max(20).default(10),
});

export type CreateProductInput = z.infer<typeof createProductSchema>;
export type UpdateProductInput = z.infer<typeof updateProductSchema>;
export type ListProductsQuery = z.infer<typeof listProductsSchema>;
export type ListAllProductsQuery = z.infer<typeof listAllProductsSchema>;

// What the module answers with.

export const productSummarySchema = z
  .object({
    id: z.string(),
    name: z.string(),
    brand: z.string(),
    price: z.number().int(),
    originalPrice: z
      .number()
      .int()
      .nullable()
      .meta({ description: 'Price before the sale, null when there is none' }),
    stock: z.number().int(),
    sold: z.number().int(),
    rating: z.number().meta({ description: 'Average with one decimal, 0 without ratings' }),
    ratingCount: z.number().int(),
    imageUrl: z.string().nullable(),
  })
  .meta({ id: 'ProductSummary' });

export const productSchema = productSummarySchema
  .extend({
    specs: z.object(
      Object.fromEntries(SPEC_FIELDS.map((field) => [field, z.string()])) as Record<
        SpecField,
        z.ZodString
      >,
    ),
    model: z
      .string()
      .nullable()
      .meta({ description: 'Shared by the versions of one phone, null when there is only one' }),
    versionName: z.string().nullable().meta({ description: 'Such as `256 GB, black`' }),
    versions: z
      .array(
        z.object({
          id: z.string(),
          versionName: z.string(),
          price: z.number().int(),
          stock: z.number().int(),
          imageUrl: z.string().nullable(),
        }),
      )
      .meta({ description: 'All versions with this one, cheapest first; empty without a model' }),
    photos: z.array(z.object({ id: z.string(), url: z.string() })).meta({
      description: 'Photos besides imageUrl, oldest first',
    }),
    createdAt: z.iso.datetime(),
    updatedAt: z.iso.datetime(),
  })
  .meta({ id: 'Product' });

const isHidden = z.boolean().meta({ description: 'Whether customers cannot see it' });

export const adminProductSummarySchema = productSummarySchema
  .extend({ isHidden })
  .meta({ id: 'AdminProductSummary' });

export const adminProductSchema = productSchema.extend({ isHidden }).meta({ id: 'AdminProduct' });

export const homeSectionsSchema = z
  .object({
    sections: z.array(z.object({ key: z.string(), items: z.array(productSummarySchema) })),
  })
  .meta({ id: 'HomeSections' });

export const productRowSchema = z.object({ items: z.array(productSummarySchema) });

export const brandListSchema = z.object({
  items: z.array(z.object({ name: z.string(), productCount: z.number().int() })),
});

export const listEventsSchema = z.object(pageQuery);

const changeSchema = z.object({
  field: z.string().meta({ description: 'As in the request, such as `price` or `specs.ram`' }),
  from: z.union([z.string(), z.number(), z.boolean()]).nullable(),
  to: z.union([z.string(), z.number(), z.boolean()]).nullable(),
});

export const productEventSchema = z
  .object({
    at: z.iso.datetime(),
    action: z.enum(['created', 'changed', 'deleted']),
    name: z.string().nullable().meta({ description: 'Null when the account is gone' }),
    changes: z.array(changeSchema),
  })
  .meta({ id: 'ProductEvent' });

export type ProductChange = z.infer<typeof changeSchema>;
export type ProductEvent = z.infer<typeof productEventSchema>;
export type ProductSummary = z.infer<typeof productSummarySchema>;
export type Product = z.infer<typeof productSchema>;
export type AdminProductSummary = z.infer<typeof adminProductSummarySchema>;
export type AdminProduct = z.infer<typeof adminProductSchema>;
