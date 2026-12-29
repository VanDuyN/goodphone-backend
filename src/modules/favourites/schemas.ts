import { z } from 'zod';
import { pageQuery } from '../../lib/pagination.js';

export const listFavouritesSchema = z.object(pageQuery);
