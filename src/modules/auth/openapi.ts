import type { ModuleDocs } from '../../lib/route-doc.js';
import { loginSchema, refreshSchema, registerSchema, sessionSchema } from './schemas.js';

export const authDocs: ModuleDocs = {
  register: {
    method: 'post',
    path: '/auth/register',
    access: 'public',
    summary: 'Open a customer account and sign in',
    body: registerSchema,
    status: 201,
    answer: sessionSchema,
    errors: ['EMAIL_TAKEN', 'TOO_MANY_REQUESTS'],
  },
  login: {
    method: 'post',
    path: '/auth/login',
    access: 'public',
    summary: 'Sign in',
    body: loginSchema,
    answer: sessionSchema,
    errors: ['INVALID_CREDENTIALS', 'ACCOUNT_BLOCKED', 'TOO_MANY_REQUESTS'],
  },
  refresh: {
    method: 'post',
    path: '/auth/refresh',
    access: 'public',
    summary: 'Trade a refresh token, which works once, for a new pair',
    body: refreshSchema,
    answer: sessionSchema,
    errors: ['INVALID_REFRESH_TOKEN'],
  },
  logout: {
    method: 'post',
    path: '/auth/logout',
    access: 'public',
    summary: 'End a sign-in',
    body: refreshSchema,
  },
};
