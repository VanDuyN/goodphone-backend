import { Router } from 'express';
import { z } from 'zod';
import { pageQuery } from '../../lib/pagination.js';
import { currentUser, type AuthGuards } from '../../middleware/auth.js';
import type { FavouriteService } from './service.js';

const listSchema = z.object(pageQuery);

export function favouriteRoutes(favourites: FavouriteService, guards: AuthGuards): Router {
  const router = Router();
  router.use(guards.requireUser);

  router.get('/', (req, res) => {
    res.json(favourites.list(currentUser(req).id, listSchema.parse(req.query)));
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
