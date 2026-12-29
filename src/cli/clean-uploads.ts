import type { ProductService } from '../modules/products/index.js';

/** Lists the photos that nothing shows any more, and deletes them only when asked to. */
export async function cleanUploads(products: ProductService, args: string[]): Promise<string> {
  const unknown = args.find((arg) => arg !== '--delete');
  if (unknown !== undefined) throw new Error(`Unknown option ${unknown}. The only one is --delete`);

  const images = await products.findUnusedImages(new Date());
  if (images.length === 0) return 'Every photo is in use';
  // A wrong DATABASE_PATH opens a new, empty database, in which no photo is in use.
  if (products.isEmpty()) {
    throw new Error('There are photos but never was a product. Is DATABASE_PATH right?');
  }

  const size = images.reduce((total, image) => total + image.bytes, 0);
  const summary = `${images.length} unused, ${Math.ceil(size / 1024)} KB`;
  const list = images.map((image) => image.url).join('\n');
  if (!args.includes('--delete')) return `${list}\n${summary}. Add --delete to remove them`;

  await products.removeImages(images.map((image) => image.url));
  return `${list}\n${summary}, deleted`;
}
