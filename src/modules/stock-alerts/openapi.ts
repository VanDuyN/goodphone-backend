import type { ModuleDocs } from '../../lib/route-doc.js';
import { stockAlertsSchema } from './schemas.js';

export const stockAlertDocs: ModuleDocs = {
  listStockAlerts: {
    method: 'get',
    path: '/me/stock-alerts',
    access: 'user',
    summary: 'The sold-out products I am waiting for, last added first',
    answer: stockAlertsSchema,
  },
  addStockAlert: {
    method: 'put',
    path: '/me/stock-alerts/:productId',
    access: 'user',
    summary: 'Mail me when a sold-out product is back',
    errors: ['NOT_FOUND', 'IN_STOCK'],
  },
  removeStockAlert: {
    method: 'delete',
    path: '/me/stock-alerts/:productId',
    access: 'user',
    summary: 'Stop waiting for a product',
  },
};
