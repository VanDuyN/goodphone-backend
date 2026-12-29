import type { Db } from '../../db/index.js';
import { notFound } from '../../lib/errors.js';
import { toPage } from '../../lib/pagination.js';
import { CustomerRepository, type CustomerRow } from './repository.js';
import type { ListCustomersQuery } from './schemas.js';

function toCustomer(row: CustomerRow) {
  return {
    id: row.id,
    email: row.email,
    firstName: row.first_name,
    lastName: row.last_name,
    phone: row.phone,
    createdAt: row.created_at,
    orderCount: row.order_count,
    totalSpent: row.total_spent,
  };
}

export class CustomerService {
  private readonly customers: CustomerRepository;

  constructor(db: Db) {
    this.customers = new CustomerRepository(db);
  }

  list(query: ListCustomersQuery) {
    const { rows, total } = this.customers.list(query);
    return toPage(rows.map(toCustomer), total, query);
  }

  get(id: string) {
    const row = this.customers.findById(id);
    if (!row) throw notFound('Customer');
    return toCustomer(row);
  }
}
