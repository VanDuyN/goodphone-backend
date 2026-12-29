import { Router } from 'express';
import type { AuthGuards } from '../../middleware/auth.js';
import { salesQuerySchema } from './schemas.js';
import type { StatsService } from './service.js';

export function adminStatsRoutes(stats: StatsService, guards: AuthGuards): Router {
  const router = Router();
  router.get('/', guards.requireAdmin, (_req, res) => {
    res.json(stats.overview());
  });
  router.get('/sales', guards.requireAdmin, (req, res) => {
    res.json(stats.sales(salesQuerySchema.parse(req.query)));
  });
  return router;
}
