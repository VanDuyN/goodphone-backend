import { Router } from 'express';
import { currentUser, type AuthGuards } from '../../middleware/auth.js';
import { listReviewsSchema, reviewSchema } from './schemas.js';
import type { ReviewService } from './service.js';

export function reviewRoutes(reviews: ReviewService, guards: AuthGuards): Router {
  const router = Router();

  router.get('/products/:id/reviews', (req, res) => {
    res.json(reviews.list(req.params.id, listReviewsSchema.parse(req.query)));
  });

  router
    .route('/products/:id/reviews/me')
    .all(guards.requireUser)
    .get((req, res) => {
      res.json(reviews.mine(req.params.id, currentUser(req).id));
    })
    .put((req, res) => {
      res.json(reviews.save(req.params.id, currentUser(req).id, reviewSchema.parse(req.body)));
    })
    .delete((req, res) => {
      reviews.removeMine(req.params.id, currentUser(req).id);
      res.status(204).end();
    });

  return router;
}

export function adminReviewRoutes(reviews: ReviewService, guards: AuthGuards): Router {
  const router = Router();
  router.use(guards.requireAdmin);

  router.delete('/:id', (req, res) => {
    reviews.removeAny(req.params.id);
    res.status(204).end();
  });

  return router;
}
