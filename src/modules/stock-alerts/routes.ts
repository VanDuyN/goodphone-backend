import { Router } from 'express';
import { currentUser, type AuthGuards } from '../../middleware/auth.js';
import type { StockAlertService } from './service.js';

export function stockAlertRoutes(alerts: StockAlertService, guards: AuthGuards): Router {
  const router = Router();
  router.use(guards.requireUser);

  router.get('/', (req, res) => {
    res.json(alerts.ids(currentUser(req).id));
  });

  router
    .route('/:productId')
    .put((req, res) => {
      alerts.add(currentUser(req).id, req.params.productId);
      res.status(204).end();
    })
    .delete((req, res) => {
      alerts.remove(currentUser(req).id, req.params.productId);
      res.status(204).end();
    });

  return router;
}
