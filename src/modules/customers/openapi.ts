import { pageOf } from '../../lib/pagination.js';
import type { ModuleDocs } from '../../lib/route-doc.js';
import { customerSchema, listCustomersSchema } from './schemas.js';

export const customerDocs: ModuleDocs = {
  listCustomers: {
    method: 'get',
    path: '/admin/customers',
    access: 'admin',
    summary: 'Search the customers',
    query: listCustomersSchema,
    answer: pageOf(customerSchema),
  },
  getCustomer: {
    method: 'get',
    path: '/admin/customers/:id',
    access: 'admin',
    summary: 'One customer',
    answer: customerSchema,
    errors: ['NOT_FOUND'],
  },
};
