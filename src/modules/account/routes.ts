import { Router } from 'express';
import { currentUser, type AuthGuards } from '../../middleware/auth.js';
import {
  limitCodeRequests,
  limitCodeTries,
  limitPasswordChecks,
} from '../../middleware/rate-limit.js';
import { toUser, type AuthService } from '../auth/index.js';
import {
  changePasswordSchema,
  confirmEmailSchema,
  deleteAccountSchema,
  requestEmailSchema,
  updateProfileSchema,
} from './schemas.js';
import type { EmailChangeService } from './email-change.js';
import type { AccountService } from './service.js';

/** `/me`: the signed-in customer's own account. */
export function accountRoutes(
  account: AccountService,
  emailChange: EmailChangeService,
  auth: AuthService,
  guards: AuthGuards,
): Router {
  const router = Router();
  router.use(guards.requireUser);

  router.get('/', (req, res) => {
    res.json(toUser(currentUser(req)));
  });

  router.patch('/', (req, res) => {
    res.json(auth.updateProfile(currentUser(req), updateProfileSchema.parse(req.body)));
  });

  // One limiter for all of these, so that they do not add up to more guesses.
  const limitGuesses = limitPasswordChecks();

  router.post('/password', limitGuesses, async (req, res) => {
    await auth.changePassword(currentUser(req), changePasswordSchema.parse(req.body));
    res.status(204).end();
  });

  router.post('/email', limitCodeRequests(), limitGuesses, async (req, res) => {
    await emailChange.request(currentUser(req), requestEmailSchema.parse(req.body));
    res.status(204).end();
  });

  router.post('/email/confirm', limitCodeTries(), (req, res) => {
    res.json(emailChange.confirm(currentUser(req), confirmEmailSchema.parse(req.body).code));
  });

  // Not `DELETE /me`: the password goes in the body, and a DELETE body can get lost on the way.
  router.post('/delete', limitGuesses, async (req, res) => {
    const { password } = deleteAccountSchema.parse(req.body);
    await account.delete(currentUser(req), password);
    res.status(204).end();
  });

  return router;
}
