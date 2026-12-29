import { toProductSummary, type ProductRow } from '../products/index.js';
import type { Line } from './schemas.js';

/** One product and how many of it, as shown in the cart and in a quote. */
export function toLine(product: ProductRow, quantity: number): Line {
  return {
    product: toProductSummary(product),
    quantity,
    lineTotal: product.price * quantity,
    available: product.stock >= quantity,
  };
}
