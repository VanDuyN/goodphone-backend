import { Router } from 'express';
import { limitResetRequests, limitResetTries } from '../../middleware/rate-limit.js';
import { confirmResetSchema, requestResetSchema } from './schemas.js';
import type { PasswordResetService } from './service.js';

export function passwordResetRoutes(resets: PasswordResetService): Router {
  const router = Router();

  router.post('/request', limitResetRequests(), (req, res) => {
    resets.request(requestResetSchema.parse(req.body).email);
    res.status(204).end();
  });

  router.post('/confirm', limitResetTries(), async (req, res) => {
    await resets.confirm(confirmResetSchema.parse(req.body));
    res.status(204).end();
  });

  return router;
}
