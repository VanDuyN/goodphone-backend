import type { Transact } from '../../db/index.js';
import { conflict } from '../../lib/errors.js';
import type { Mail } from '../../lib/mailer.js';
import type { MailQueue } from '../mail-queue/index.js';
import type { ProductService } from '../products/index.js';
import type { DueAlert, StockAlertRepository } from './repository.js';

const createMail = ({ email, firstName, productName }: DueAlert): Mail => ({
  to: email,
  subject: `${productName} đã có hàng trở lại`,
  text: `Chào ${firstName},

${productName} mà bạn chờ đã có hàng trở lại. Số lượng có hạn, cửa hàng không giữ máy trước.

Good Phone`,
});

/** One mail to everybody who asked for it when a sold-out phone can be bought again. */
export class StockAlertService {
  constructor(
    private readonly alerts: StockAlertRepository,
    private readonly products: ProductService,
    private readonly queue: MailQueue,
    private readonly transact: Transact,
  ) {}

  ids(userId: string) {
    return { productIds: this.alerts.productIds(userId) };
  }

  add(userId: string, productId: string) {
    if (this.products.require(productId).stock > 0) {
      throw conflict('IN_STOCK', 'This phone can be bought right now');
    }
    this.alerts.add(userId, productId, new Date().toISOString());
  }

  remove(userId: string, productId: string) {
    this.alerts.remove(userId, productId);
  }

  /**
   * Looks for phones that are back. Stock returns in several ways (an admin, a cancelled order),
   * so the server asks now and then instead of every one of them having to tell. Returns the
   * number of mails.
   */
  sendDue(): number {
    return this.transact(() => {
      const due = this.alerts.due();
      for (const alert of due) {
        this.queue.add(alert.userId, createMail(alert));
        this.alerts.remove(alert.userId, alert.productId);
      }
      return due.length;
    });
  }
}
