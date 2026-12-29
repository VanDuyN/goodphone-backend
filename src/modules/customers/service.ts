import { notFound } from '../../lib/errors.js';
import { toPage } from '../../lib/pagination.js';
import type { AuthService } from '../auth/index.js';
import { toCustomer } from './presenter.js';
import type { CustomerRepository } from './repository.js';
import type { ListCustomersQuery } from './schemas.js';

export class CustomerService {
  constructor(
    private readonly customers: CustomerRepository,
    private readonly auth: AuthService,
  ) {}

  list(query: ListCustomersQuery) {
    const { rows, total } = this.customers.list(query);
    return toPage(rows.map(toCustomer), total, query);
  }

  get(id: string) {
    const row = this.customers.findById(id);
    if (!row) throw notFound('Customer');
    return toCustomer(row);
  }

  /** Looks the customer up first, so that an admin can never be blocked. */
  block(id: string) {
    this.auth.block(this.get(id).id);
    return this.get(id);
  }

  unblock(id: string) {
    this.auth.unblock(this.get(id).id);
    return this.get(id);
  }
}
