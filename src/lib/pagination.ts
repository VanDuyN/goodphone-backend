import { z } from 'zod';

export const pageQuery = {
  page: z.coerce.number().int().min(1).max(1_000_000).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
};

export interface PageRequest {
  page: number;
  limit: number;
}

export interface Page<T> {
  items: T[];
  pagination: { page: number; limit: number; total: number; totalPages: number };
}

export const offsetOf = ({ page, limit }: PageRequest) => (page - 1) * limit;

export function toPage<T>(items: T[], total: number, { page, limit }: PageRequest): Page<T> {
  return { items, pagination: { page, limit, total, totalPages: Math.ceil(total / limit) } };
}

export const pageOf = <Item extends z.ZodType>(item: Item) =>
  z.object({
    items: z.array(item),
    pagination: z.object({
      page: z.number().int(),
      limit: z.number().int(),
      total: z.number().int(),
      totalPages: z.number().int(),
    }),
  });
