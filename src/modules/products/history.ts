import type { ProductRow } from './repository.js';
import type { ProductChange, Specs } from './schemas.js';

/** What an admin decides about a product, by the names the API uses. */
function editableFields(row: ProductRow): Record<string, ProductChange['from']> {
  const specs = Object.entries(JSON.parse(row.specs) as Specs);
  return {
    name: row.name,
    brand: row.brand,
    price: row.price,
    originalPrice: row.original_price,
    stock: row.stock,
    isHidden: row.is_hidden,
    model: row.model,
    versionName: row.version_name,
    imageUrl: row.image_url,
    ...Object.fromEntries(specs.map(([field, value]) => [`specs.${field}`, value])),
  };
}

export function changesBetween(before: ProductRow, after: ProductRow): ProductChange[] {
  const old = editableFields(before);
  return Object.entries(editableFields(after)).flatMap(([field, to]) => {
    const from = old[field] ?? null;
    return from === to ? [] : [{ field, from, to }];
  });
}
