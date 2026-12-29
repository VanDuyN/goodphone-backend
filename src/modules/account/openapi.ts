import type { ModuleDocs } from '../../lib/route-doc.js';
import { userSchema } from '../auth/index.js';
import {
  changePasswordSchema,
  confirmEmailSchema,
  deleteAccountSchema,
  requestEmailSchema,
  updateProfileSchema,
} from './schemas.js';

export const accountDocs: ModuleDocs = {
  getProfile: {
    method: 'get',
    path: '/me',
    access: 'user',
    summary: 'The account that is signed in',
    answer: userSchema,
  },
  updateProfile: {
    method: 'patch',
    path: '/me',
    access: 'user',
    summary: 'Change name or phone',
    body: updateProfileSchema,
    answer: userSchema,
  },
  changePassword: {
    method: 'post',
    path: '/me/password',
    access: 'user',
    summary: 'Change the password, which ends every sign-in',
    body: changePasswordSchema,
    errors: ['INVALID_CREDENTIALS', 'TOO_MANY_REQUESTS'],
  },
  requestEmail: {
    method: 'post',
    path: '/me/email',
    access: 'user',
    summary: 'Mail a code to the address that the account should get',
    body: requestEmailSchema,
    errors: ['INVALID_CREDENTIALS', 'EMAIL_TAKEN', 'TOO_MANY_REQUESTS', 'MAIL_UNAVAILABLE'],
  },
  confirmEmail: {
    method: 'post',
    path: '/me/email/confirm',
    access: 'user',
    summary: 'Change the address with the code from the mail',
    body: confirmEmailSchema,
    answer: userSchema,
    errors: ['INVALID_EMAIL_CODE', 'EMAIL_TAKEN', 'TOO_MANY_REQUESTS'],
  },
  deleteAccount: {
    method: 'post',
    path: '/me/delete',
    access: 'user',
    summary: 'Delete the account for good',
    body: deleteAccountSchema,
    errors: ['INVALID_CREDENTIALS', 'FORBIDDEN', 'ORDERS_IN_PROGRESS', 'TOO_MANY_REQUESTS'],
  },
};
