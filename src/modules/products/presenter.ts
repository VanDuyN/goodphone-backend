import type { EventRow, PhotoRow, ProductRow } from './repository.js';
import type {
  AdminProduct,
  AdminProductSummary,
  Product,
  ProductChange,
  ProductEvent,
  ProductSummary,
  Specs,
} from './schemas.js';

export function toProductSummary(row: ProductRow): ProductSummary {
  return {
    id: row.id,
    name: row.name,
    brand: row.brand,
    price: row.price,
    originalPrice: row.original_price,
    stock: row.stock,
    sold: row.sold,
    rating: Math.round(row.rating * 10) / 10,
    ratingCount: row.rating_count,
    imageUrl: row.image_url,
  };
}

export function toProduct(row: ProductRow, photos: PhotoRow[]): Product {
  return {
    ...toProductSummary(row),
    specs: JSON.parse(row.specs) as Specs,
    photos: photos.map(({ id, url }) => ({ id, url })),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export const toAdminProductSummary = (row: ProductRow): AdminProductSummary => ({
  ...toProductSummary(row),
  isHidden: row.is_hidden,
});

export const toAdminProduct = (row: ProductRow, photos: PhotoRow[]): AdminProduct => ({
  ...toProduct(row, photos),
  isHidden: row.is_hidden,
});

export function toProductEvent(row: EventRow): ProductEvent {
  return {
    at: row.created_at,
    action: row.action,
    name: row.user_name,
    changes: JSON.parse(row.changes) as ProductChange[],
  };
}
