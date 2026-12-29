import { Router } from 'express';
import { currentUser, type AuthGuards } from '../../middleware/auth.js';
import {
  limitLogins,
  limitPasswordChecks,
  limitRegistrations,
} from '../../middleware/rate-limit.js';
import { toUser } from './presenter.js';
import {
  changePasswordSchema,
  deleteAccountSchema,
  loginSchema,
  refreshSchema,
  registerSchema,
  updateProfileSchema,
} from './schemas.js';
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

export function profileRoutes(auth: AuthService, guards: AuthGuards): Router {
  const router = Router();
  router.use(guards.requireUser);

  router.get('/', (req, res) => {
    res.json(toUser(currentUser(req)));
  });

  router.patch('/', (req, res) => {
    res.json(auth.updateProfile(currentUser(req), updateProfileSchema.parse(req.body)));
  });

  // One limiter for both, so that they do not add up to more guesses.
  const limitGuesses = limitPasswordChecks();

  router.post('/password', limitGuesses, async (req, res) => {
    await auth.changePassword(currentUser(req), changePasswordSchema.parse(req.body));
    res.status(204).end();
  });

  // Not `DELETE /me`: the password goes in the body, and a DELETE body can get lost on the way.
  router.post('/delete', limitGuesses, async (req, res) => {
    const { password } = deleteAccountSchema.parse(req.body);
    await auth.deleteAccount(currentUser(req), password);
    res.status(204).end();
  });

  return router;
}
