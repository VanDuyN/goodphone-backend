import type { OrderAction, OrderStatus } from './status.js';

export const RETURN_STATUSES = ['requested', 'accepted', 'rejected', 'refunded'] as const;
export type ReturnStatus = (typeof RETURN_STATUSES)[number];

const DAY_MS = 86_400_000;

interface Returnable {
  user_id: string | null;
  status: OrderStatus;
  delivered_at: string | null;
  return_status: ReturnStatus | null;
}

/** Once per order, counted from the delivery. Guests have no account to follow the return with. */
export function canRequestReturn(order: Returnable, days: number, now = new Date()): boolean {
  if (order.user_id === null || order.return_status !== null) return false;
  if (order.status !== 'delivered' && order.status !== 'completed') return false;
  if (order.delivered_at === null) return false;
  return Date.parse(order.delivered_at) + days * DAY_MS > now.getTime();
}

/** What the shop can do with a return now. */
export function returnActions(status: ReturnStatus | null): OrderAction[] {
  if (status === 'requested') return ['accept_return', 'reject_return'];
  return status === 'accepted' ? ['refund_return'] : [];
}
