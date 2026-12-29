import type { ModuleDocs } from '../../lib/route-doc.js';
import { statsSchema } from './schemas.js';

export const statsDocs: ModuleDocs = {
  getStats: {
    method: 'get',
    path: '/admin/stats',
    access: 'admin',
    summary: 'The numbers of the admin home screen',
    answer: statsSchema,
  },
};
