import type { Db } from '../../db/index.js';
import { addDays, dayOf, startOfDay } from '../../lib/vietnam-time.js';
import { ORDER_STATUSES } from '../orders/status.js';
import { ProductRepository } from '../products/repository.js';
import { toProductSummary } from '../products/presenter.js';
import { StatsRepository, type DaySales } from './repository.js';

export const LOW_STOCK = 5;
const LOW_STOCK_LIMIT = 10;
const CHART_DAYS = 7;

const revenueOf = (days: DaySales[]) => days.reduce((sum, day) => sum + day.revenue, 0);

export class StatsService {
  private readonly stats: StatsRepository;
  private readonly products: ProductRepository;

  constructor(db: Db) {
    this.stats = new StatsRepository(db);
    this.products = new ProductRepository(db);
  }

  overview(now = new Date()) {
    const today = dayOf(now);
    const monthStart = `${today.slice(0, 7)}-01`;
    const chartStart = addDays(today, 1 - CHART_DAYS);
    const sales = this.stats.salesByDay(
      startOfDay(monthStart < chartStart ? monthStart : chartStart),
    );
    const counts = new Map(this.stats.ordersByStatus().map((row) => [row.status, row.count]));
    const lowStock = this.products.list({
      maxStock: LOW_STOCK,
      sort: 'stock_asc',
      page: 1,
      limit: LOW_STOCK_LIMIT,
    });

    return {
      ordersByStatus: Object.fromEntries(
        ORDER_STATUSES.map((status) => [status, counts.get(status) ?? 0]),
      ),
      revenueToday: revenueOf(sales.filter(({ day }) => day === today)),
      revenueMonth: revenueOf(sales.filter(({ day }) => day >= monthStart)),
      salesByDay: Array.from({ length: CHART_DAYS }, (_, index) => {
        const day = addDays(chartStart, index);
        return sales.find((entry) => entry.day === day) ?? { day, orders: 0, revenue: 0 };
      }),
      lowStock: lowStock.rows.map(toProductSummary),
      lowStockTotal: lowStock.total,
    };
  }
}
