import type { ModuleDocs } from '../../lib/route-doc.js';
import { addCartItemSchema, cartSchema, setCartItemSchema } from './schemas.js';

export const cartDocs: ModuleDocs = {
  getCart: {
    method: 'get',
    path: '/cart',
    access: 'user',
    summary: 'My cart, with the prices and stock of now',
    answer: cartSchema,
  },
  addCartItem: {
    method: 'post',
    path: '/cart/items',
    access: 'user',
    summary: 'Add to the quantity of a product',
    body: addCartItemSchema,
    answer: cartSchema,
    errors: ['NOT_FOUND', 'QUANTITY_LIMIT', 'INSUFFICIENT_STOCK'],
  },
  setCartItem: {
    method: 'put',
    path: '/cart/items/:productId',
    access: 'user',
    summary: 'Set the quantity of a product',
    body: setCartItemSchema,
    answer: cartSchema,
    errors: ['NOT_FOUND', 'QUANTITY_LIMIT', 'INSUFFICIENT_STOCK'],
  },
  removeCartItem: {
    method: 'delete',
    path: '/cart/items/:productId',
    access: 'user',
    summary: 'Take a product out of the cart',
    answer: cartSchema,
    errors: ['NOT_FOUND'],
  },
  clearCart: {
    method: 'delete',
    path: '/cart',
    access: 'user',
    summary: 'Empty the cart',
    answer: cartSchema,
  },
};
