import type { DiscountRow } from './repository.js';
import type { Discount } from './schemas.js';

export const toDiscount = (row: DiscountRow): Discount => ({
  code: row.code,
  kind: row.kind,
  value: row.value,
  maxAmount: row.max_amount,
  minSubtotal: row.min_subtotal,
  startsOn: row.starts_on,
  endsOn: row.ends_on,
  maxUses: row.max_uses,
  oncePerCustomer: row.once_per_customer,
  isActive: row.is_active,
  timesUsed: row.times_used,
  createdAt: row.created_at,
});
