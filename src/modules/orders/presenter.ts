import type { OrderItemRow, OrderSummaryRow } from './repository.js';
import type { AdminOrder, Order, OrderSummary } from './schemas.js';
import { nextStatus, type OrderAction } from './status.js';

export function toOrderSummary(row: OrderSummaryRow, allowedActions: OrderAction[]): OrderSummary {
  return {
    id: row.id,
    code: row.code,
    isGuest: row.user_id === null,
    status: row.status,
    cancelledBy: row.cancelled_by,
    cancelReason: row.cancel_reason,
    recipientName: row.recipient_name,
    phone: row.phone,
    itemCount: row.item_count,
    subtotal: row.subtotal,
    discountCode: row.discount_code,
    discount: row.discount,
    shippingFee: row.shipping_fee,
    total: row.total,
    payment: {
      method: row.payment_method,
      status: row.payment_status,
      reference: row.payment_reference,
    },
    allowedActions,
    return:
      row.return_status && row.return_requested_at
        ? {
            status: row.return_status,
            reason: row.return_reason ?? '',
            answer: row.return_answer,
            requestedAt: row.return_requested_at,
            decidedAt: row.return_decided_at,
            refundedAt: row.refunded_at,
          }
        : null,
    createdAt: row.created_at,
    confirmedAt: row.confirmed_at,
    shippedAt: row.shipped_at,
    deliveredAt: row.delivered_at,
    completedAt: row.completed_at,
    cancelledAt: row.cancelled_at,
  };
}

export function toOrder(
  row: OrderSummaryRow,
  items: OrderItemRow[],
  allowedActions: OrderAction[],
): Order {
  return {
    ...toOrderSummary(row, allowedActions),
    shippingAddress: {
      street: row.street,
      ward: row.ward,
      district: row.district,
      city: row.city,
    },
    note: row.note,
    items: items.map((item) => ({
      productId: item.product_id,
      name: item.name,
      imageUrl: item.image_url,
      unitPrice: item.unit_price,
      quantity: item.quantity,
      lineTotal: item.unit_price * item.quantity,
    })),
  };
}

/** What only the shop sees. The customer is null on guest orders and closed accounts. */
export function toAdminFields(row: OrderSummaryRow): Pick<AdminOrder, 'customer' | 'nextStatus'> {
  return {
    customer: row.user_id
      ? {
          id: row.user_id,
          email: row.customer_email,
          firstName: row.customer_first_name,
          lastName: row.customer_last_name,
        }
      : null,
    nextStatus: nextStatus(row.status, row.user_id === null),
  };
}
