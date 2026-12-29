import type { OrderItemRow, OrderSummaryRow } from './repository.js';

export function toOrderSummary(row: OrderSummaryRow, allowedActions: string[]) {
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
    shippingFee: row.shipping_fee,
    total: row.total,
    payment: {
      method: row.payment_method,
      status: row.payment_status,
      reference: row.payment_reference,
    },
    allowedActions,
    createdAt: row.created_at,
    confirmedAt: row.confirmed_at,
    shippedAt: row.shipped_at,
    deliveredAt: row.delivered_at,
    completedAt: row.completed_at,
    cancelledAt: row.cancelled_at,
  };
}

export function toOrder(row: OrderSummaryRow, items: OrderItemRow[], allowedActions: string[]) {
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
