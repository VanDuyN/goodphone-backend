import { toPage, type PageRequest } from '../../lib/pagination.js';
import { toProductSummary, type ProductService } from '../products/index.js';
import type { FavouriteRepository } from './repository.js';

export class FavouriteService {
  constructor(
    private readonly favourites: FavouriteRepository,
    private readonly products: ProductService,
  ) {}

  list(userId: string, page: PageRequest) {
    const { rows, total } = this.favourites.list(userId, page);
    return toPage(rows.map(toProductSummary), total, page);
  }

  ids(userId: string) {
    return { productIds: this.favourites.productIds(userId) };
  }

  add(userId: string, productId: string) {
    this.products.require(productId);
    this.favourites.add(userId, productId, new Date().toISOString());
  }

  remove(userId: string, productId: string) {
    this.favourites.remove(userId, productId);
  }
}
