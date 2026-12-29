import { Router } from 'express';
import { currentUser, type AuthGuards } from '../../middleware/auth.js';
import { listFavouritesSchema } from './schemas.js';
import type { FavouriteService } from './service.js';

export function favouriteRoutes(favourites: FavouriteService, guards: AuthGuards): Router {
  const router = Router();
  router.use(guards.requireUser);

  router.get('/', (req, res) => {
    res.json(favourites.list(currentUser(req).id, listFavouritesSchema.parse(req.query)));
  });

  router.get('/ids', (req, res) => {
    res.json(favourites.ids(currentUser(req).id));
  });

  router.put('/:productId', (req, res) => {
    favourites.add(currentUser(req).id, req.params.productId);
    res.status(204).end();
  });

  router.delete('/:productId', (req, res) => {
    favourites.remove(currentUser(req).id, req.params.productId);
    res.status(204).end();
  });

  return router;
}
