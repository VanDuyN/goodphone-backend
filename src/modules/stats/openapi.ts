import type { ModuleDocs } from '../../lib/route-doc.js';
import { salesQuerySchema, salesReportSchema, statsSchema } from './schemas.js';

export const statsDocs: ModuleDocs = {
  getStats: {
    method: 'get',
    path: '/admin/stats',
    access: 'admin',
    summary: 'The numbers of the admin home screen',
    answer: statsSchema,
  },
  getSalesReport: {
    method: 'get',
    path: '/admin/stats/sales',
    access: 'admin',
    summary: 'Sales and best sellers of a span of days',
    query: salesQuerySchema,
    answer: salesReportSchema,
  },
};
