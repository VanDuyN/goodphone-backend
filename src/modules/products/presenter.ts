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

export function toProduct(row: ProductRow, photos: PhotoRow[], versions: ProductRow[]): Product {
  return {
    ...toProductSummary(row),
    specs: JSON.parse(row.specs) as Specs,
    model: row.model,
    versionName: row.version_name,
    versions: versions.map((version) => ({
      id: version.id,
      versionName: version.version_name ?? version.name,
      price: version.price,
      stock: version.stock,
      imageUrl: version.image_url,
    })),
    photos: photos.map(({ id, url }) => ({ id, url })),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export const toAdminProductSummary = (row: ProductRow): AdminProductSummary => ({
  ...toProductSummary(row),
  isHidden: row.is_hidden,
});

export const toAdminProduct = (
  row: ProductRow,
  photos: PhotoRow[],
  versions: ProductRow[],
): AdminProduct => ({
  ...toProduct(row, photos, versions),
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
