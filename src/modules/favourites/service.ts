import type { Db } from '../../db/index.js';
import { notFound } from '../../lib/errors.js';
import { toPage, type PageRequest } from '../../lib/pagination.js';
import { ProductRepository } from '../products/repository.js';
import { toProductSummary } from '../products/presenter.js';
import { FavouriteRepository } from './repository.js';

export class FavouriteService {
  private readonly favourites: FavouriteRepository;
  private readonly products: ProductRepository;

  constructor(db: Db) {
    this.favourites = new FavouriteRepository(db);
    this.products = new ProductRepository(db);
  }

  list(userId: string, page: PageRequest) {
    const { rows, total } = this.favourites.list(userId, page);
    return toPage(rows.map(toProductSummary), total, page);
  }

  ids(userId: string) {
    return { productIds: this.favourites.productIds(userId) };
  }

  add(userId: string, productId: string) {
    if (!this.products.findById(productId)) throw notFound('Product');
    this.favourites.add(userId, productId, new Date().toISOString());
  }

  remove(userId: string, productId: string) {
    this.favourites.remove(userId, productId);
  }
}
