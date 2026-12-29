import { Router } from 'express';
import { currentUser, type AuthGuards } from '../../middleware/auth.js';
import {
  cancelOrderSchema,
  createOrderSchema,
  listOrdersSchema,
  lookupOrderSchema,
  quoteSchema,
} from './schemas.js';
import type { OrderService } from './service.js';

export function orderRoutes(orders: OrderService, guards: AuthGuards): Router {
  const router = Router();

  router.post('/quote', guards.optionalUser, (req, res) => {
    res.json(orders.quote(req.user, quoteSchema.parse(req.body)));
  });

  router.post('/', guards.optionalUser, (req, res) => {
    res.status(201).json(orders.create(req.user, createOrderSchema.parse(req.body)));
  });

  router.post('/lookup', (req, res) => {
    res.json(orders.lookup(lookupOrderSchema.parse(req.body)));
  });

  router.use(guards.requireUser);

  router.get('/', (req, res) => {
    res.json(orders.listForCustomer(currentUser(req), listOrdersSchema.parse(req.query)));
  });

  router.get('/:id', (req, res) => {
    res.json(orders.getForCustomer(currentUser(req), req.params.id));
  });

  router.post('/:id/cancel', (req, res) => {
    const { reason } = cancelOrderSchema.parse(req.body);
    res.json(orders.cancelAsCustomer(currentUser(req), req.params.id, reason));
  });

  router.post('/:id/confirm-received', (req, res) => {
    res.json(orders.confirmReceived(currentUser(req), req.params.id));
  });

  return router;
}
