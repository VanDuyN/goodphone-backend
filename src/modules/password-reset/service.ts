import type { Logger } from 'pino';
import { ApiError } from '../../lib/errors.js';
import type { Mail, SendMail } from '../../lib/mailer.js';
import type { AuthService, UserRow } from '../auth/index.js';
import { CODE_LIFETIME_MINUTES, type OneTimeCodes } from '../one-time-codes/index.js';
import type { ResetConfirmation } from './schemas.js';

const PURPOSE = 'password-reset';

/** The app is in Vietnamese, so its mails are too. */
const createMail = (user: UserRow, code: string): Mail => ({
  to: user.email,
  subject: 'Mã đặt lại mật khẩu Good Phone',
  text: `Chào ${user.first_name},

Mã đặt lại mật khẩu của bạn là: ${code}

Mã dùng được một lần, trong ${CODE_LIFETIME_MINUTES} phút. Đừng đưa mã này cho bất kỳ ai.
Nếu bạn không yêu cầu đặt lại mật khẩu, hãy bỏ qua thư này: mật khẩu vẫn như cũ.

Good Phone`,
});

export class PasswordResetService {
  constructor(
    private readonly codes: OneTimeCodes,
    private readonly auth: AuthService,
    /** Undefined when this server has no way to send mail. */
    private readonly sendMail: SendMail | undefined,
    private readonly logger: Logger,
  ) {}

  /**
   * Says nothing about whether the account exists. The mail is not waited for, because the time
   * it takes would tell.
   */
  request(email: string) {
    if (!this.sendMail) {
      throw new ApiError(503, 'MAIL_UNAVAILABLE', 'This server cannot send mail');
    }
    const user = this.auth.findByEmail(email);
    const code = user && this.codes.issue(user.id, PURPOSE, user.email);
    if (!code) return;
    this.sendMail(createMail(user, code)).catch((error: unknown) => {
      this.logger.error({ err: error, userId: user.id }, 'password reset mail not sent');
    });
  }

  async confirm({ email, code, newPassword }: ResetConfirmation) {
    const user = this.auth.findByEmail(email);
    // The code is used up before the slow hashing, so two requests cannot share it.
    // It has to come from the mailbox that the account has now, not from an earlier one.
    if (!user || this.codes.use(user.id, PURPOSE, code) !== user.email) {
      throw new ApiError(400, 'INVALID_RESET_CODE', 'The code is wrong or no longer valid');
    }
    await this.auth.replacePassword(user.id, newPassword);
  }
}
