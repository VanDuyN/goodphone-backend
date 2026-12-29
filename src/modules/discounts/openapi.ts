import { pageOf } from '../../lib/pagination.js';
import type { ModuleDocs } from '../../lib/route-doc.js';
import {
  createDiscountSchema,
  discountSchema,
  listDiscountsSchema,
  updateDiscountSchema,
} from './schemas.js';

export const discountDocs: ModuleDocs = {
  listDiscounts: {
    method: 'get',
    path: '/admin/discounts',
    access: 'admin',
    summary: 'The discount codes, newest first',
    query: listDiscountsSchema,
    answer: pageOf(discountSchema),
  },
  createDiscount: {
    method: 'post',
    path: '/admin/discounts',
    access: 'admin',
    summary: 'Make a discount code',
    body: createDiscountSchema,
    answer: discountSchema,
    status: 201,
    errors: ['DISCOUNT_EXISTS'],
  },
  updateDiscount: {
    method: 'patch',
    path: '/admin/discounts/:code',
    access: 'admin',
    summary: 'Change the limits of a code, or switch it off',
    body: updateDiscountSchema,
    answer: discountSchema,
    errors: ['NOT_FOUND'],
  },
};
