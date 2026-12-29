import type { Transact } from '../../db/index.js';
import { conflict, notFound } from '../../lib/errors.js';
import type { UserRow } from '../auth/index.js';
import type { ProductService } from '../products/index.js';
import type { OrderRepository, OrderRow } from './repository.js';
import { canRequestReturn, type ReturnStatus } from './return-rules.js';
import type { OrderService } from './service.js';

const notPossible = (reason: string) => conflict('RETURN_NOT_POSSIBLE', reason);

/**
 * Sending back a whole order: the customer asks, the shop agrees or not, and gives the money back
 * once the phones have arrived. The order stays `completed`, with its payment `refunded`.
 */
export class ReturnService {
  constructor(
    private readonly orders: OrderService,
    private readonly repository: OrderRepository,
    private readonly products: ProductService,
    private readonly transact: Transact,
    /** 0 when the shop takes nothing back. */
    private readonly days: number,
    /** Called in the transaction that saves the step. */
    private readonly onChange: (order: OrderRow) => void,
  ) {}

  request(user: UserRow, id: string, reason: string) {
    this.transact(() => {
      const row = this.repository.findById(id);
      if (row?.user_id !== user.id) throw notFound('Order');
      if (!canRequestReturn(row, this.days)) {
        throw notPossible(
          `An order can be returned once, within ${this.days} days of its delivery`,
        );
      }
      // Asking to send it back says that it has arrived.
      if (row.status === 'delivered') this.orders.confirmReceived(user, id);
      const updated: OrderRow = {
        ...this.require(id),
        return_status: 'requested',
        return_reason: reason,
        return_requested_at: new Date().toISOString(),
      };
      this.repository.updateReturn(updated);
      this.onChange(updated);
    });
    return this.orders.getForCustomer(user, id);
  }

  accept(id: string) {
    return this.move(id, 'requested', () => ({
      return_status: 'accepted',
      return_decided_at: new Date().toISOString(),
    }));
  }

  reject(id: string, answer: string) {
    return this.move(id, 'requested', () => ({
      return_status: 'rejected',
      return_answer: answer,
      return_decided_at: new Date().toISOString(),
    }));
  }

  /** `restock` is for phones that can be sold again. */
  refund(id: string, restock: boolean) {
    return this.move(id, 'accepted', () => {
      for (const { product_id, quantity } of this.repository.items(id)) {
        this.products.addSold(product_id, -quantity);
        if (restock) this.products.returnStock(product_id, quantity);
      }
      return {
        return_status: 'refunded',
        refunded_at: new Date().toISOString(),
        payment_status: 'refunded',
      };
    });
  }

  private move(id: string, from: ReturnStatus, change: () => Partial<OrderRow>) {
    this.transact(() => {
      const row = this.require(id);
      if (row.return_status !== from) {
        throw notPossible(
          row.return_status
            ? `The return is ${row.return_status}`
            : 'Nobody asked to return this order',
        );
      }
      const updated = { ...row, ...change() };
      this.repository.updateReturn(updated);
      this.onChange(updated);
    });
    return this.orders.getForAdmin(id);
  }

  private require(id: string) {
    const row = this.repository.findById(id);
    if (!row) throw notFound('Order');
    return row;
  }
}
