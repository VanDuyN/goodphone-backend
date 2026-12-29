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
  blockCustomer: {
    method: 'post',
    path: '/admin/customers/:id/block',
    access: 'admin',
    summary: 'Sign a customer out everywhere and refuse the next sign-in',
    answer: customerSchema,
    errors: ['NOT_FOUND'],
  },
  unblockCustomer: {
    method: 'post',
    path: '/admin/customers/:id/unblock',
    access: 'admin',
    summary: 'Let a blocked customer sign in again',
    answer: customerSchema,
    errors: ['NOT_FOUND'],
  },
};
