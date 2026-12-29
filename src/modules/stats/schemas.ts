import { z } from 'zod';
import { ORDER_STATUSES } from '../orders/index.js';
import { productSummarySchema } from '../products/index.js';
import { addDays, daySchema } from '../../lib/vietnam-time.js';

const MAX_DAYS = 366;

export const salesQuerySchema = z
  .object({ from: daySchema, to: daySchema })
  .refine(({ from, to }) => from <= to, { path: ['to'], message: 'Must not be before from' })
  .refine(({ from, to }) => to < addDays(from, MAX_DAYS), {
    path: ['to'],
    message: `At most ${MAX_DAYS} days`,
  });

// What the module answers with.

const amount = z.object({ orders: z.number().int(), revenue: z.number().int() });
const daySales = amount.extend({ day: z.iso.date() });

export const statsSchema = z
  .object({
    ordersByStatus: z.record(z.enum(ORDER_STATUSES), z.number().int()),
    revenueToday: z.number().int(),
    revenueMonth: z.number().int(),
    salesByDay: z.array(daySales),
    lowStock: z.array(productSummarySchema),
    lowStockTotal: z.number().int(),
    openReturns: z.object({ requested: z.number().int(), accepted: z.number().int() }),
  })
  .meta({ id: 'Stats' });

export const salesReportSchema = amount
  .extend({
    from: z.iso.date(),
    to: z.iso.date(),
    days: z.array(daySales),
    topProducts: z.array(
      z.object({
        productId: z.string(),
        name: z.string(),
        quantity: z.number().int(),
        amount: z.number().int(),
      }),
    ),
  })
  .meta({ id: 'SalesReport' });

export type SalesQuery = z.infer<typeof salesQuerySchema>;
export type SalesReport = z.infer<typeof salesReportSchema>;
export type Stats = z.infer<typeof statsSchema>;
