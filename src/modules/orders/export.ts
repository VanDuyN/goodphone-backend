import { toCsv } from '../../lib/csv.js';
import { minuteOf } from '../../lib/vietnam-time.js';
import type { OrderItemRow, OrderRow, OrderSummaryRow } from './repository.js';

// The file is read by the people of the shop, so it speaks their language, like the mails do.
const STATUS: Record<OrderRow['status'], string> = {
  pending: 'Chờ xác nhận',
  confirmed: 'Đã xác nhận',
  shipping: 'Đang giao',
  delivered: 'Đã giao',
  completed: 'Hoàn thành',
  cancelled: 'Đã hủy',
};
const PAYMENT_METHOD: Record<OrderRow['payment_method'], string> = {
  cod: 'Khi nhận hàng',
  mock_card: 'Thẻ (thử)',
};
const PAYMENT_STATUS: Record<OrderRow['payment_status'], string> = {
  unpaid: 'Chưa trả',
  paid: 'Đã trả',
  refunded: 'Đã hoàn tiền',
};

const HEADER = [
  'Mã đơn',
  'Ngày đặt',
  'Trạng thái',
  'Người nhận',
  'Điện thoại',
  'Địa chỉ',
  'Sản phẩm',
  'Số lượng',
  'Tiền hàng',
  'Giảm giá',
  'Mã giảm giá',
  'Phí giao',
  'Tổng tiền',
  'Cách trả tiền',
  'Thanh toán',
  'Ghi chú',
  'Lý do hủy',
];

/** One row per order. Amounts are plain numbers, so that a spreadsheet can add them up. */
export function toOrderCsv(orders: { order: OrderSummaryRow; items: OrderItemRow[] }[]): string {
  const rows = orders.map(({ order, items }) => [
    order.code,
    minuteOf(new Date(order.created_at)),
    STATUS[order.status],
    order.recipient_name,
    // With spaces it stays text; as a number it would lose the 0 in front.
    order.phone.replace(/^(\d{4})(\d{3})/, '$1 $2 '),
    [order.street, order.ward, order.district, order.city].filter(Boolean).join(', '),
    items.map((item) => `${item.quantity} x ${item.name}`).join('; '),
    order.item_count,
    order.subtotal,
    order.discount,
    order.discount_code,
    order.shipping_fee,
    order.total,
    PAYMENT_METHOD[order.payment_method],
    PAYMENT_STATUS[order.payment_status],
    order.note,
    order.cancel_reason,
  ]);
  return toCsv([HEADER, ...rows]);
}
