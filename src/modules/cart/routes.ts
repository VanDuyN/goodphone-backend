import { Router } from 'express';
import { currentUser, type AuthGuards } from '../../middleware/auth.js';
import { addCartItemSchema, setCartItemSchema } from './schemas.js';
import type { CartService } from './service.js';

export function cartRoutes(cart: CartService, guards: AuthGuards): Router {
  const router = Router();
  router.use(guards.requireUser);

  router.get('/', (req, res) => {
    res.json(cart.get(currentUser(req).id));
  });

  router.post('/items', (req, res) => {
    res.json(cart.add(currentUser(req).id, addCartItemSchema.parse(req.body)));
  });

  router.put('/items/:productId', (req, res) => {
    const { quantity } = setCartItemSchema.parse(req.body);
    res.json(cart.set(currentUser(req).id, req.params.productId, quantity));
  });

  router.delete('/items/:productId', (req, res) => {
    res.json(cart.remove(currentUser(req).id, req.params.productId));
  });

  router.delete('/', (req, res) => {
    res.json(cart.clear(currentUser(req).id));
  });

  return router;
}
