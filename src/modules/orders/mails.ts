import type { Mail } from '../../lib/mailer.js';
import type { AuthService, UserRow } from '../auth/index.js';
import type { MailQueue } from '../mail-queue/index.js';
import type { OrderRow } from './repository.js';

const money = new Intl.NumberFormat('vi-VN');

type Content = Pick<Mail, 'subject' | 'text'>;

/** The app is in Vietnamese, so its mails are too. Steps that need no mail give undefined. */
function describe(order: OrderRow): Content | undefined {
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

function describeReturn(order: OrderRow): Content | undefined {
  if (order.return_status === 'accepted') {
    return {
      subject: `Cửa hàng nhận trả đơn hàng ${order.code}`,
      text: `Cửa hàng đồng ý nhận lại đơn hàng ${order.code}.
Sau khi nhận được máy, cửa hàng sẽ hoàn ${money.format(order.total)} đ.`,
    };
  }
  if (order.return_status === 'rejected') {
    return {
      subject: `Yêu cầu trả đơn hàng ${order.code} không được chấp nhận`,
      text: `Cửa hàng không nhận trả đơn hàng ${order.code}.
Lý do: ${order.return_answer ?? ''}`,
    };
  }
  if (order.return_status === 'refunded') {
    return {
      subject: `Đã hoàn tiền đơn hàng ${order.code}`,
      text: `Cửa hàng đã nhận lại máy của đơn hàng ${order.code} và hoàn ${money.format(order.total)} đ.`,
    };
  }
  return undefined;
}

/** What the shop has to know because somebody else did it. */
function describeForShop(order: OrderRow): Content | undefined {
  if (order.status === 'pending') {
    return {
      subject: `Đơn hàng mới ${order.code}`,
      text: `Có đơn hàng mới ${order.code}, tổng cộng ${money.format(order.total)} đ.
Mở ứng dụng để xác nhận đơn.`,
    };
  }
  if (order.status === 'cancelled' && order.cancelled_by === 'customer') {
    return {
      subject: `Khách đã hủy đơn hàng ${order.code}`,
      text: `Khách đã hủy đơn hàng ${order.code}.
Lý do: ${order.cancel_reason ?? ''}`,
    };
  }
  return undefined;
}

function describeReturnForShop(order: OrderRow): Content | undefined {
  if (order.return_status !== 'requested') return undefined;
  return {
    subject: `Khách muốn trả đơn hàng ${order.code}`,
    text: `Khách yêu cầu trả đơn hàng ${order.code}.
Lý do: ${order.return_reason ?? ''}`,
  };
}

/** The address and phone number stay out: nobody has checked that the mailbox is the customer's. */
export function createOrderMail(content: Content | undefined, user: UserRow): Mail | undefined {
  return (
    content && {
      to: user.email,
      subject: content.subject,
      text: `Chào ${user.first_name},\n\n${content.text}\n\nGood Phone`,
    }
  );
}

/**
 * Tells customers with an account how their order is doing, and the shop what it has to act on.
 * Guests leave no mail address.
 */
export class OrderMailer {
  constructor(
    private readonly auth: AuthService,
    private readonly queue: MailQueue,
    private readonly shopEmail: string | undefined,
  ) {}

  send(order: OrderRow) {
    this.queueMail(order, describe(order));
    this.tellShop(describeForShop(order));
  }

  /** The same for a request to send the order back. */
  sendReturn(order: OrderRow) {
    this.queueMail(order, describeReturn(order));
    this.tellShop(describeReturnForShop(order));
  }

  private tellShop(content: Content | undefined) {
    if (content && this.shopEmail) this.queue.add(null, { to: this.shopEmail, ...content });
  }

  private queueMail(order: OrderRow, content: Content | undefined) {
    const user = order.user_id === null ? undefined : this.auth.findById(order.user_id);
    const mail = user && createOrderMail(content, user);
    if (mail) this.queue.add(user.id, mail);
  }
}
