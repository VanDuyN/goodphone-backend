import { pageOf } from '../../lib/pagination.js';
import type { ModuleDocs } from '../../lib/route-doc.js';
import { productSummarySchema } from '../products/index.js';
import { favouriteIdsSchema, listFavouritesSchema } from './schemas.js';

export const favouriteDocs: ModuleDocs = {
  listFavourites: {
    method: 'get',
    path: '/me/favourites',
    access: 'user',
    summary: 'My favourite products, last added first',
    query: listFavouritesSchema,
    answer: pageOf(productSummarySchema),
  },
  listFavouriteIds: {
    method: 'get',
    path: '/me/favourites/ids',
    access: 'user',
    summary: 'The ids of all my favourites, to draw the hearts',
    answer: favouriteIdsSchema,
  },
  addFavourite: {
    method: 'put',
    path: '/me/favourites/:productId',
    access: 'user',
    summary: 'Add a product to my favourites',
    errors: ['NOT_FOUND'],
  },
  removeFavourite: {
    method: 'delete',
    path: '/me/favourites/:productId',
    access: 'user',
    summary: 'Remove a product from my favourites',
  },
};
