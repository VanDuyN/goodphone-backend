import { Router } from 'express';
import { currentUser, type AuthGuards } from '../../middleware/auth.js';
import {
  limitLogins,
  limitPasswordChanges,
  limitRegistrations,
} from '../../middleware/rate-limit.js';
import {
  changePasswordSchema,
  loginSchema,
  refreshSchema,
  registerSchema,
  updateProfileSchema,
} from './schemas.js';
import { toUser, type AuthService } from './service.js';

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

export function profileRoutes(auth: AuthService, guards: AuthGuards): Router {
  const router = Router();
  router.use(guards.requireUser);

  router.get('/', (req, res) => {
    res.json(toUser(currentUser(req)));
  });

  router.patch('/', (req, res) => {
    res.json(auth.updateProfile(currentUser(req), updateProfileSchema.parse(req.body)));
  });

  router.post('/password', limitPasswordChanges(), async (req, res) => {
    await auth.changePassword(currentUser(req), changePasswordSchema.parse(req.body));
    res.status(204).end();
  });

  return router;
}
