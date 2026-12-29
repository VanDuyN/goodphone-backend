import { Router } from 'express';
import { currentUser, type AuthGuards } from '../../middleware/auth.js';
import { limitGuestOrders, limitLookups } from '../../middleware/rate-limit.js';
import type { CheckoutService } from './checkout.js';
import {
  advanceOrderSchema,
  cancelByLookupSchema,
  cancelOrderSchema,
  changeDeliverySchema,
  createOrderSchema,
  exportOrdersSchema,
  listAllOrdersSchema,
  listOrdersSchema,
  lookupOrderSchema,
  orderHeadersSchema,
  quoteSchema,
} from './schemas.js';
import type { OrderService } from './service.js';

export function orderRoutes(
  checkout: CheckoutService,
  orders: OrderService,
  guards: AuthGuards,
): Router {
  const router = Router();
  const lookupLimit = limitLookups();

  router.post('/quote', guards.optionalUser, (req, res) => {
    res.json(checkout.quote(req.user, quoteSchema.parse(req.body)));
  });

  router.post('/', guards.optionalUser, limitGuestOrders(), (req, res) => {
    const { 'Idempotency-Key': key } = orderHeadersSchema.parse({
      'Idempotency-Key': req.get('Idempotency-Key'),
    });
    res.status(201).json(checkout.create(req.user, createOrderSchema.parse(req.body), key));
  });

  router.post('/lookup', lookupLimit, (req, res) => {
    res.json(orders.lookup(lookupOrderSchema.parse(req.body)));
  });

  router.post('/lookup/cancel', lookupLimit, (req, res) => {
    res.json(orders.cancelByLookup(cancelByLookupSchema.parse(req.body)));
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

  router.patch('/:id/delivery', (req, res) => {
    const input = changeDeliverySchema.parse(req.body);
    res.json(orders.changeDeliveryAsCustomer(currentUser(req), req.params.id, input));
  });

  router.post('/:id/confirm-received', (req, res) => {
    res.json(orders.confirmReceived(currentUser(req), req.params.id));
  });

  return router;
}

export function adminOrderRoutes(orders: OrderService, guards: AuthGuards): Router {
  const router = Router();
  router.use(guards.requireAdmin);

  router.get('/', (req, res) => {
    res.json(orders.listForAdmin(listAllOrdersSchema.parse(req.query)));
  });

  router.get('/export', (req, res) => {
    const csv = orders.exportForAdmin(exportOrdersSchema.parse(req.query));
    res.attachment('orders.csv').send(csv);
  });

  router.get('/:id', (req, res) => {
    res.json(orders.getForAdmin(req.params.id));
  });

  router.post('/:id/advance', (req, res) => {
    res.json(
      orders.advance(currentUser(req), req.params.id, advanceOrderSchema.parse(req.body).from),
    );
  });

  router.post('/:id/cancel', (req, res) => {
    res.json(
      orders.cancelAsAdmin(
        currentUser(req),
        req.params.id,
        cancelOrderSchema.parse(req.body).reason,
      ),
    );
  });

  router.patch('/:id/delivery', (req, res) => {
    res.json(orders.changeDeliveryAsAdmin(req.params.id, changeDeliverySchema.parse(req.body)));
  });

  return router;
}
