import type { Logger } from 'pino';
import type { Mail, SendMail } from '../../lib/mailer.js';
import type { AuthService, UserRow } from '../auth/index.js';
import type { OrderRow } from './repository.js';

const money = new Intl.NumberFormat('vi-VN');

/** The app is in Vietnamese, so its mails are too. Steps that need no mail give undefined. */
function describe(order: OrderRow): { subject: string; text: string } | undefined {
  if (order.status === 'pending') {
    return {
      subject: `Đã nhận đơn hàng ${order.code}`,
      text: `Good Phone đã nhận đơn hàng ${order.code}, tổng cộng ${money.format(order.total)} đ.
Cửa hàng sẽ xác nhận đơn trong thời gian sớm nhất.`,
    };
  }
  if (order.status === 'shipping') {
    return {
      subject: `Đơn hàng ${order.code} đang được giao`,
      text: `Đơn hàng ${order.code} đã được giao cho đơn vị vận chuyển.
Khi nhận được hàng, hãy bấm "Đã nhận hàng" trong ứng dụng.`,
    };
  }
  // Whoever cancels an order knows about it.
  if (order.status === 'cancelled' && order.cancelled_by === 'admin') {
    return {
      subject: `Đơn hàng ${order.code} đã bị hủy`,
      text: `Cửa hàng đã hủy đơn hàng ${order.code}.
Lý do: ${order.cancel_reason ?? ''}`,
    };
  }
  return undefined;
}

/** The address and phone number stay out: nobody has checked that the mailbox is the customer's. */
export function createOrderMail(order: OrderRow, user: UserRow): Mail | undefined {
  const content = describe(order);
  return (
    content && {
      to: user.email,
      subject: content.subject,
      text: `Chào ${user.first_name},\n\n${content.text}\n\nGood Phone`,
    }
  );
}

/** Tells customers with an account how their order is doing. Guests leave no mail address. */
export class OrderMailer {
  constructor(
    private readonly auth: AuthService,
    /** Undefined when this server has no way to send mail. */
    private readonly sendMail: SendMail | undefined,
    private readonly logger: Logger,
  ) {}

  /** Not waited for, and a mail that fails does not undo what happened to the order. */
  send(order: OrderRow) {
    const user = order.user_id === null ? undefined : this.auth.findById(order.user_id);
    const mail = user && createOrderMail(order, user);
    if (!mail) return;
    this.sendMail?.(mail).catch((error: unknown) => {
      this.logger.error({ err: error, orderId: order.id }, 'order mail not sent');
    });
  }
}
