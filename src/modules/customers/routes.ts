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

  return router;
}
