import type { Request, RequestHandler } from 'express';
import { forbidden, unauthorized } from '../lib/errors.js';
import type { UserRow } from '../modules/auth/repository.js';
import type { AuthService } from '../modules/auth/service.js';

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      user?: UserRow;
    }
  }
}

export interface AuthGuards {
  /** Anonymous requests pass; a token that is present must still be valid. */
  optionalUser: RequestHandler;
  requireUser: RequestHandler;
  requireAdmin: RequestHandler;
}

export function createAuthGuards(auth: AuthService): AuthGuards {
  const readUser = (req: Request) => {
    const header = req.get('authorization');
    if (!header) return undefined;
    const token = /^Bearer (\S+)$/i.exec(header)?.[1];
    if (!token) throw unauthorized();
    return auth.authenticate(token);
  };

  return {
    optionalUser: (req, _res, next) => {
      req.user = readUser(req);
      next();
    },
    requireUser: (req, _res, next) => {
      req.user = readUser(req);
      if (!req.user) throw unauthorized();
      next();
    },
    requireAdmin: (req, _res, next) => {
      req.user = readUser(req);
      if (!req.user) throw unauthorized();
      if (req.user.role !== 'admin') throw forbidden();
      next();
    },
  };
}

/** The signed-in user, for handlers mounted behind requireUser or requireAdmin. */
export function currentUser(req: Request): UserRow {
  if (!req.user) throw unauthorized();
  return req.user;
}
