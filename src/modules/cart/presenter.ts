import { toProductSummary, type ProductRow } from '../products/index.js';

/** One product and how many of it, as shown in the cart and in a quote. */
export function toLine(product: ProductRow, quantity: number) {
  return {
    product: toProductSummary(product),
    quantity,
    lineTotal: product.price * quantity,
    available: product.stock >= quantity,
  };
}
