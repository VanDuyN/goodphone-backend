import type { CustomerRow } from './repository.js';
import type { Customer } from './schemas.js';

export function toCustomer(row: CustomerRow): Customer {
  return {
    id: row.id,
    email: row.email,
    firstName: row.first_name,
    lastName: row.last_name,
    phone: row.phone,
    createdAt: row.created_at,
    orderCount: row.order_count,
    totalSpent: row.total_spent,
    isBlocked: row.blocked_at !== null,
  };
}
