import type { Db } from '../../db/index.js';
import { notFound } from '../../lib/errors.js';
import { toPage } from '../../lib/pagination.js';
import { toCustomer } from './presenter.js';
import { CustomerRepository } from './repository.js';
import type { ListCustomersQuery } from './schemas.js';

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
