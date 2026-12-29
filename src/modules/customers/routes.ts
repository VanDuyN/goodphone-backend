import { Router } from 'express';
import type { AuthGuards } from '../../middleware/auth.js';
import { listCustomersSchema } from './schemas.js';
import type { CustomerService } from './service.js';

export function adminCustomerRoutes(customers: CustomerService, guards: AuthGuards): Router {
  const router = Router();
  router.use(guards.requireAdmin);

  router.get('/', (req, res) => {
    res.json(customers.list(listCustomersSchema.parse(req.query)));
  });

  router.get('/:id', (req, res) => {
    res.json(customers.get(req.params.id));
  });

  router.post('/:id/block', (req, res) => {
    res.json(customers.block(req.params.id));
  });

  router.post('/:id/unblock', (req, res) => {
    res.json(customers.unblock(req.params.id));
  });

  return router;
}
