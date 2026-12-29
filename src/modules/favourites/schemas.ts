import { z } from 'zod';
import { pageQuery } from '../../lib/pagination.js';

export const listFavouritesSchema = z.object(pageQuery);

// What the module answers with.

export const favouriteIdsSchema = z.object({ productIds: z.array(z.string()) });
