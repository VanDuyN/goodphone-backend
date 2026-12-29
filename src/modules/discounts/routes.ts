import { Router } from 'express';
import type { AuthGuards } from '../../middleware/auth.js';
import { createDiscountSchema, listDiscountsSchema, updateDiscountSchema } from './schemas.js';
import type { DiscountService } from './service.js';

export function adminDiscountRoutes(discounts: DiscountService, guards: AuthGuards): Router {
  const router = Router();
  router.use(guards.requireAdmin);

  router.get('/', (req, res) => {
    res.json(discounts.list(listDiscountsSchema.parse(req.query)));
  });

  router.post('/', (req, res) => {
    res.status(201).json(discounts.create(createDiscountSchema.parse(req.body)));
  });

  router.patch('/:code', (req, res) => {
    res.json(discounts.update(req.params.code, updateDiscountSchema.parse(req.body)));
  });

  return router;
}
