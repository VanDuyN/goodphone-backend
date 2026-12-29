import { Router } from 'express';
import { limitLogins, limitRegistrations } from '../../middleware/rate-limit.js';
import { loginSchema, refreshSchema, registerSchema } from './schemas.js';
import type { AuthService } from './service.js';

export function authRoutes(auth: AuthService): Router {
  const router = Router();

  router.post('/register', limitRegistrations(), async (req, res) => {
    res.status(201).json(await auth.register(registerSchema.parse(req.body)));
  });

  router.post('/login', ...limitLogins(), async (req, res) => {
    res.json(await auth.login(loginSchema.parse(req.body)));
  });

  router.post('/refresh', (req, res) => {
    res.json(auth.refresh(refreshSchema.parse(req.body).refreshToken));
  });

  router.post('/logout', (req, res) => {
    auth.logout(refreshSchema.parse(req.body).refreshToken);
    res.status(204).end();
  });

  return router;
}
