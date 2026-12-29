import { Router } from 'express';
import { currentUser, type AuthGuards } from '../../middleware/auth.js';
import { createAddressSchema, updateAddressSchema } from './schemas.js';
import type { AddressService } from './service.js';

export function addressRoutes(addresses: AddressService, guards: AuthGuards): Router {
  const router = Router();
  router.use(guards.requireUser);

  router.get('/', (req, res) => {
    res.json(addresses.list(currentUser(req).id));
  });

  router.post('/', (req, res) => {
    const input = createAddressSchema.parse(req.body);
    res.status(201).json(addresses.create(currentUser(req).id, input));
  });

  router.patch('/:id', (req, res) => {
    const input = updateAddressSchema.parse(req.body);
    res.json(addresses.update(currentUser(req).id, req.params.id, input));
  });

  router.delete('/:id', (req, res) => {
    addresses.delete(currentUser(req).id, req.params.id);
    res.status(204).end();
  });

  return router;
}
