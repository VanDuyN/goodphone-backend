import { z } from 'zod';

// What the module answers with.

export const stockAlertsSchema = z.object({ productIds: z.array(z.string()) });
