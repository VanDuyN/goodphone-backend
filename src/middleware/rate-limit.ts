import type { Request, RequestHandler } from 'express';
import { ipKeyGenerator, rateLimit } from 'express-rate-limit';
import { ApiError } from '../lib/errors.js';

const MINUTE = 60_000;

interface Rule {
  minutes: number;
  limit: number;
  /** Counts only refused requests, so people who get it right are never slowed down. */
  failuresOnly?: boolean;
  /** Told apart by address unless this returns something more specific. */
  key?: (req: Request) => string;
  skip?: (req: Request) => boolean;
}

const addressOf = (req: Request) => ipKeyGenerator(req.ip ?? '');
/** Needs a guard in front of it. */
const accountOf = (req: Request) => req.user?.id ?? addressOf(req);

/** Counts in memory: enough for the single process this server runs as. */
const limiter = ({ minutes, limit, failuresOnly = false, key = addressOf, skip }: Rule) =>
  rateLimit({
    windowMs: minutes * MINUTE,
    limit,
    skipSuccessfulRequests: failuresOnly,
    keyGenerator: key,
    skip: skip ?? (() => false),
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    handler: (_req, _res, next) => {
      next(new ApiError(429, 'TOO_MANY_REQUESTS', 'Too many attempts, try again later'));
    },
  });

/**
 * One guesser is stopped per account they try, and in total. The account is always combined with
 * the address, so nobody can lock the owner out by failing on purpose from somewhere else.
 */
export const limitLogins = (): RequestHandler[] => [
  limiter({ minutes: 15, limit: 100, failuresOnly: true }),
  limiter({
    minutes: 15,
    limit: 10,
    failuresOnly: true,
    key: (req) => {
      const { email } = (req.body ?? {}) as { email?: unknown };
      return `${addressOf(req)} ${typeof email === 'string' ? email.trim().toLowerCase().slice(0, 254) : ''}`;
    },
  }),
];

export const limitRegistrations = () => limiter({ minutes: 60, limit: 20 });

/** Each request can send a mail to somebody else's address. */
export const limitCodeRequests = () => limiter({ minutes: 60, limit: 10 });

export const limitCodeTries = () => limiter({ minutes: 15, limit: 20, failuresOnly: true });

/** Needs `requireUser` in front of it. */
export const limitPasswordChecks = () =>
  limiter({
    minutes: 15,
    limit: 10,
    failuresOnly: true,
    key: accountOf,
  });

export const limitLookups = () => limiter({ minutes: 15, limit: 30, failuresOnly: true });

/** Every order takes stock, so a visitor without an account cannot empty the shop with a script. */
export const limitGuestOrders = () =>
  limiter({ minutes: 60, limit: 20, skip: (req) => req.user !== undefined });

/** Faster than anyone types, slower than a script that wants to bury the staff. */
export const limitChatMessages = () => limiter({ minutes: 1, limit: 20, key: accountOf });

/** One person answers several customers. */
export const limitStaffChatMessages = () => limiter({ minutes: 1, limit: 60, key: accountOf });

/** An app that connects again after every drop waits longer each time and stays far below this. */
export const limitEventStreams = () => limiter({ minutes: 1, limit: 30, key: accountOf });
