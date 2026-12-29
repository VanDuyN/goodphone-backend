import type { ModuleDocs } from '../../lib/route-doc.js';
import {
  addressListSchema,
  addressSchema,
  createAddressSchema,
  updateAddressSchema,
} from './schemas.js';

export const addressDocs: ModuleDocs = {
  listAddresses: {
    method: 'get',
    path: '/addresses',
    access: 'user',
    summary: 'My addresses, the default one first',
    answer: addressListSchema,
  },
  createAddress: {
    method: 'post',
    path: '/addresses',
    access: 'user',
    summary: 'Save an address',
    body: createAddressSchema,
    status: 201,
    answer: addressSchema,
    errors: ['QUANTITY_LIMIT'],
  },
  updateAddress: {
    method: 'patch',
    path: '/addresses/:id',
    access: 'user',
    summary: 'Change an address, or make it the default',
    body: updateAddressSchema,
    answer: addressSchema,
    errors: ['NOT_FOUND'],
  },
  deleteAddress: {
    method: 'delete',
    path: '/addresses/:id',
    access: 'user',
    summary: 'Delete an address',
    errors: ['NOT_FOUND'],
  },
};
