import type { Logger } from 'pino';
import type { Transact } from '../../db/index.js';
import { ApiError } from '../../lib/errors.js';
import type { Mail, SendMail } from '../../lib/mailer.js';
import { toUser, type AuthService, type UserRow } from '../auth/index.js';
import type { MailQueue } from '../mail-queue/index.js';
import { CODE_LIFETIME_MINUTES, type OneTimeCodes } from '../one-time-codes/index.js';
import type { EmailRequest } from './schemas.js';

const PURPOSE = 'email-change';

const codeMail = (user: UserRow, to: string, code: string): Mail => ({
  to,
  subject: 'Mã xác nhận email mới Good Phone',
  text: `Chào ${user.first_name},

Mã xác nhận để dùng địa chỉ này cho tài khoản Good Phone là: ${code}

Mã dùng được một lần, trong ${CODE_LIFETIME_MINUTES} phút. Đừng đưa mã này cho bất kỳ ai.
Nếu bạn không yêu cầu đổi email, hãy bỏ qua thư này.

Good Phone`,
});

/** Goes to the old address: its owner has to hear of it when somebody else did this. */
const noticeMail = (user: UserRow): Mail => ({
  to: user.email,
  subject: 'Email tài khoản Good Phone đã được đổi',
  text: `Chào ${user.first_name},

Tài khoản Good Phone của bạn vừa được đổi sang một địa chỉ email khác. Từ giờ bạn đăng nhập bằng địa chỉ mới.
Nếu bạn không làm việc này, hãy liên hệ cửa hàng ngay.

Good Phone`,
});

/** The address is the sign-in name, so a new one counts only once its mailbox is proven. */
export class EmailChangeService {
  constructor(
    private readonly codes: OneTimeCodes,
    private readonly auth: AuthService,
    private readonly mailQueue: MailQueue,
    /** Undefined when this server has no way to send mail. */
    private readonly sendMail: SendMail | undefined,
    private readonly transact: Transact,
    private readonly logger: Logger,
  ) {}

  async request(user: UserRow, { email, password }: EmailRequest) {
    if (!this.sendMail) throw this.mailUnavailable('This server cannot send mail');
    await this.auth.checkPassword(user, password);
    this.auth.requireSamePassword(user);
    this.auth.requireFreeEmail(email);

    const code = this.codes.issue(user.id, PURPOSE, email);
    if (!code) {
      throw new ApiError(429, 'TOO_MANY_REQUESTS', 'Wait a minute before asking for another code');
    }
    try {
      await this.sendMail(codeMail(user, email, code));
    } catch (error) {
      this.codes.withdraw(user.id, PURPOSE);
      this.logger.error({ err: error, userId: user.id }, 'email change mail not sent');
      throw this.mailUnavailable('The mail could not be sent, try again later');
    }
  }

  confirm(user: UserRow, code: string) {
    const email = this.codes.use(user.id, PURPOSE, code);
    if (!email) {
      throw new ApiError(400, 'INVALID_EMAIL_CODE', 'The code is wrong or no longer valid');
    }
    this.transact(() => {
      this.auth.changeEmail(user.id, email);
      this.mailQueue.add(user.id, noticeMail(user));
    });
    return toUser({ ...user, email });
  }

  private mailUnavailable(message: string) {
    return new ApiError(503, 'MAIL_UNAVAILABLE', message);
  }
}
