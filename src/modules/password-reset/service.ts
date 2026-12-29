import { createHmac, randomInt, timingSafeEqual } from 'node:crypto';
import type { Logger } from 'pino';
import type { Transact } from '../../db/index.js';
import { ApiError } from '../../lib/errors.js';
import type { Mail, SendMail } from '../../lib/mailer.js';
import type { AuthService, UserRow } from '../auth/index.js';
import type { PasswordResetRepository } from './repository.js';
import type { ResetConfirmation } from './schemas.js';

const MINUTE = 60_000;
const LIFETIME_MINUTES = 15;
const MAX_ATTEMPTS = 5;

/** The app is in Vietnamese, so its mails are too. */
const createMail = (user: UserRow, code: string): Mail => ({
  to: user.email,
  subject: 'Mã đặt lại mật khẩu Good Phone',
  text: `Chào ${user.first_name},

Mã đặt lại mật khẩu của bạn là: ${code}

Mã dùng được một lần, trong ${LIFETIME_MINUTES} phút. Đừng đưa mã này cho bất kỳ ai.
Nếu bạn không yêu cầu đặt lại mật khẩu, hãy bỏ qua thư này: mật khẩu vẫn như cũ.

Good Phone`,
});

export class PasswordResetService {
  constructor(
    private readonly resets: PasswordResetRepository,
    private readonly auth: AuthService,
    private readonly transact: Transact,
    /** Undefined when this server has no way to send mail. */
    private readonly sendMail: SendMail | undefined,
    private readonly secret: string,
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
    if (!user) return;

    const now = Date.now();
    // Whoever keeps asking must not fill the mailbox, nor get five new guesses each time.
    const previous = this.resets.find(user.id);
    if (previous && Date.parse(previous.created_at) > now - MINUTE) return;

    const code = String(randomInt(10 ** 8)).padStart(8, '0');
    this.resets.save({
      user_id: user.id,
      code_hash: this.hash(user.id, code),
      attempts: 0,
      created_at: new Date(now).toISOString(),
      expires_at: new Date(now + LIFETIME_MINUTES * MINUTE).toISOString(),
    });
    this.sendMail(createMail(user, code)).catch((error: unknown) => {
      this.logger.error({ err: error, userId: user.id }, 'password reset mail not sent');
    });
  }

  async confirm({ email, code, newPassword }: ResetConfirmation) {
    const user = this.auth.findByEmail(email);
    // The code is used up before the slow hashing, so two requests cannot share it.
    if (!user || !this.useCode(user.id, code)) {
      throw new ApiError(400, 'INVALID_RESET_CODE', 'The code is wrong or no longer valid');
    }
    await this.auth.replacePassword(user.id, newPassword);
  }

  private useCode(userId: string, code: string): boolean {
    return this.transact(() => {
      const reset = this.resets.find(userId);
      if (!reset || reset.attempts >= MAX_ATTEMPTS) return false;
      if (reset.expires_at <= new Date().toISOString()) return false;
      const expected = Buffer.from(reset.code_hash);
      if (!timingSafeEqual(expected, Buffer.from(this.hash(userId, code)))) {
        this.resets.countAttempt(userId);
        return false;
      }
      this.resets.delete(userId);
      return true;
    });
  }

  /** Keyed, because eight digits are quickly tried out on a stolen database. */
  private hash(userId: string, code: string) {
    return createHmac('sha256', this.secret)
      .update(`password-reset:${userId}:${code}`)
      .digest('hex');
  }
}
