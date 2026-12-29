import { z } from 'zod';
import { ORDER_STATUSES } from '../orders/index.js';
import { productSummarySchema } from '../products/index.js';

// What the module answers with.

const amount = z.object({ orders: z.number().int(), revenue: z.number().int() });

export const statsSchema = z
  .object({
    ordersByStatus: z.record(z.enum(ORDER_STATUSES), z.number().int()),
    revenueToday: z.number().int(),
    revenueMonth: z.number().int(),
    salesByDay: z.array(amount.extend({ day: z.iso.date() })),
    lowStock: z.array(productSummarySchema),
    lowStockTotal: z.number().int(),
  })
  .meta({ id: 'Stats' });

export type Stats = z.infer<typeof statsSchema>;
