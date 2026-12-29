import type { ModuleDocs } from '../../lib/route-doc.js';
import { confirmResetSchema, requestResetSchema } from './schemas.js';

export const passwordResetDocs: ModuleDocs = {
  requestPasswordReset: {
    method: 'post',
    path: '/auth/password-reset/request',
    access: 'public',
    summary: 'Mail a code for a new password, if the account exists',
    body: requestResetSchema,
    errors: ['MAIL_UNAVAILABLE', 'TOO_MANY_REQUESTS'],
  },
  confirmPasswordReset: {
    method: 'post',
    path: '/auth/password-reset/confirm',
    access: 'public',
    summary: 'Set a new password with the code, which ends every sign-in',
    body: confirmResetSchema,
    errors: ['INVALID_RESET_CODE', 'TOO_MANY_REQUESTS'],
  },
};
