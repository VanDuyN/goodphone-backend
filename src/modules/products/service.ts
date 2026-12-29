import { randomUUID } from 'node:crypto';
import type { Transact } from '../../db/index.js';
import { ApiError, conflict, notFound } from '../../lib/errors.js';
import type { ImageStore, StoredImage } from '../../lib/images.js';
import { toPage } from '../../lib/pagination.js';
import { toSearchText } from '../../lib/search.js';
import { toProduct, toProductSummary } from './presenter.js';
import { MAIN_BRANDS } from './brands.js';
import type { ProductRepository, ProductRow } from './repository.js';
import {
  SPEC_FIELDS,
  type CreateProductInput,
  type ListProductsQuery,
  type Specs,
  type UpdateProductInput,
} from './schemas.js';

/** Always yields every spec field, taking the first value that is set. */
function mergeSpecs(...sources: (Partial<Record<keyof Specs, string | undefined>> | undefined)[]) {
  return Object.fromEntries(
    SPEC_FIELDS.map((field) => [
      field,
      sources.map((source) => source?.[field]).find((value) => value !== undefined) ?? '',
    ]),
  );
}

const HOUR_MS = 60 * 60 * 1000;
/** Besides the main photo. */
const MAX_PHOTOS = 8;

export class ProductService {
  constructor(
    private readonly products: ProductRepository,
    private readonly images: ImageStore,
    private readonly transact: Transact,
    /** Lets modules that hold on to products let go of one, without this module knowing them. */
    private readonly onRemoved: (productId: string) => void,
  ) {}

  list(query: ListProductsQuery) {
    const { rows, total } = this.products.list(query);
    return toPage(rows.map(toProductSummary), total, query);
  }

  home(limit: number) {
    const section = (key: string, brand?: string) => ({
      key,
      items: this.products
        .list({ brand, sort: 'newest', page: 1, limit })
        .rows.map(toProductSummary),
    });
    return {
      sections: [
        section('all'),
        ...MAIN_BRANDS.map((brand) => section(brand, brand)),
        section('other', 'other'),
      ],
    };
  }

  brands() {
    return { items: this.products.brands() };
  }

  get(id: string) {
    return this.present(this.require(id));
  }

  async create(input: CreateProductInput, image?: Buffer) {
    const now = new Date().toISOString();
    const row: ProductRow = {
      id: randomUUID(),
      name: input.name,
      name_search: toSearchText(input.name),
      brand: input.brand,
      price: input.price,
      original_price: input.originalPrice ?? null,
      stock: input.stock,
      sold: 0,
      rating: 0,
      rating_count: 0,
      image_url: image ? await this.images.save(image) : null,
      specs: JSON.stringify(mergeSpecs(input.specs)),
      created_at: now,
      updated_at: now,
      deleted_at: null,
    };
    this.products.insert(row);
    return this.present(row);
  }

  update(id: string, input: UpdateProductInput) {
    const current = this.require(id);
    if (input.expectedStock !== undefined && input.expectedStock !== current.stock) {
      throw conflict('STOCK_CHANGED', `The stock is now ${current.stock}; load the product again`);
    }
    const name = input.name ?? current.name;
    const price = input.price ?? current.price;
    if (input.originalPrice && input.originalPrice <= price) {
      throw new ApiError(400, 'VALIDATION_ERROR', 'The request is not valid', [
        { field: 'originalPrice', message: `Must be higher than the price, ${price}` },
      ]);
    }
    const original =
      input.originalPrice === undefined ? current.original_price : input.originalPrice;
    const row: ProductRow = {
      ...current,
      name,
      name_search: toSearchText(name),
      brand: input.brand ?? current.brand,
      price,
      // A price raised to the old one or above ends the sale.
      original_price: original !== null && original > price ? original : null,
      stock: input.stock ?? current.stock,
      specs: JSON.stringify(mergeSpecs(input.specs, JSON.parse(current.specs) as Specs)),
      updated_at: new Date().toISOString(),
    };
    this.products.update(row);
    return this.present(row);
  }

  async replaceImage(id: string, image: Buffer) {
    this.require(id);
    const imageUrl = await this.images.save(image);
    // Read again: the product may have changed or gone while the file was written.
    const current = this.products.findById(id);
    if (!current) {
      await this.images.remove(imageUrl);
      throw notFound('Product');
    }
    this.products.setImage(id, imageUrl, new Date().toISOString());
    await this.discardImage(current);
    return this.get(id);
  }

  async addPhoto(id: string, image: Buffer) {
    this.requireRoomForPhoto(id);
    const url = await this.images.save(image);
    try {
      // Checked again: the product may have changed or gone while the file was written.
      this.transact(() => {
        this.requireRoomForPhoto(id);
        const now = new Date().toISOString();
        this.products.insertPhoto({ id: randomUUID(), product_id: id, url, added_at: now });
      });
    } catch (error) {
      await this.images.remove(url);
      throw error;
    }
    return this.get(id);
  }

  async removePhoto(id: string, photoId: string) {
    this.require(id);
    const photo = this.products.listPhotos(id).find((row) => row.id === photoId);
    if (!photo) throw notFound('Photo');
    this.products.deletePhoto(photoId);
    await this.images.remove(photo.url);
  }

  async remove(id: string) {
    const { product, photos } = this.transact(() => {
      const row = this.require(id);
      const gallery = this.products.listPhotos(id);
      for (const photo of gallery) this.products.deletePhoto(photo.id);
      this.products.softDelete(id, new Date().toISOString());
      this.onRemoved(id);
      return { product: row, photos: gallery };
    });
    await this.discardImage(product);
    await this.removeImages(photos.map((photo) => photo.url));
  }

  /** Whether the shop never had a product, not even one that was deleted. */
  isEmpty(): boolean {
    return !this.products.hasAny();
  }

  /** The product as stored, for rules in other modules. Undefined when it is not sold (any more). */
  find(id: string): ProductRow | undefined {
    return this.products.findById(id);
  }

  require(id: string): ProductRow {
    const row = this.find(id);
    if (!row) throw notFound('Product');
    return row;
  }

  /** Returns false, and changes nothing, when fewer than `quantity` are left. */
  takeStock(id: string, quantity: number): boolean {
    return this.products.takeStock(id, quantity);
  }

  returnStock(id: string, quantity: number) {
    this.products.returnStock(id, quantity);
  }

  /** Takes a negative number when a sale is undone. */
  addSold(id: string, quantity: number) {
    this.products.addSold(id, quantity);
  }

  setRating(id: string, rating: { average: number; count: number }) {
    this.products.setRating(id, rating);
  }

  /**
   * Photos that no product or order shows. An upload that was cut off, or a crash, leaves them.
   * Those of the last hour are left out, because their product may be about to be saved.
   */
  async findUnusedImages(now: Date): Promise<StoredImage[]> {
    const saved = await this.images.list();
    const inUse = new Set(this.products.listImagesInUse());
    return saved.filter(
      ({ url, savedAt }) => !inUse.has(url) && now.getTime() - savedAt.getTime() > HOUR_MS,
    );
  }

  async removeImages(urls: string[]): Promise<void> {
    for (const url of urls) await this.images.remove(url);
  }

  private present(row: ProductRow) {
    return toProduct(row, this.products.listPhotos(row.id));
  }

  private requireRoomForPhoto(id: string) {
    this.require(id);
    if (this.products.listPhotos(id).length >= MAX_PHOTOS) {
      throw conflict(
        'TOO_MANY_PHOTOS',
        `A product has at most ${MAX_PHOTOS} photos in its gallery`,
      );
    }
  }

  private async discardImage({ id, image_url }: ProductRow) {
    if (image_url && !this.products.isImageInOrders(id, image_url)) {
      await this.images.remove(image_url);
    }
  }
}
