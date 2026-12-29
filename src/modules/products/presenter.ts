import type { ProductRow } from './repository.js';
import type { Product, ProductSummary, Specs } from './schemas.js';

export function toProductSummary(row: ProductRow): ProductSummary {
  return {
    id: row.id,
    name: row.name,
    brand: row.brand,
    price: row.price,
    stock: row.stock,
    sold: row.sold,
    rating: Math.round(row.rating * 10) / 10,
    ratingCount: row.rating_count,
    imageUrl: row.image_url,
  };
}

export function toProduct(row: ProductRow): Product {
  return {
    ...toProductSummary(row),
    specs: JSON.parse(row.specs) as Specs,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}
