import { randomUUID } from 'node:crypto';
import type { Transact } from '../../db/index.js';
import { ApiError, conflict, notFound } from '../../lib/errors.js';
import type { ImageStore, StoredImage } from '../../lib/images.js';
import { toPage, type PageRequest } from '../../lib/pagination.js';
import { toSearchText } from '../../lib/search.js';
import type { UserRow } from '../auth/index.js';
import { changesBetween } from './history.js';
import {
  toAdminProduct,
  toAdminProductSummary,
  toProduct,
  toProductEvent,
  toProductSummary,
} from './presenter.js';
import { MAIN_BRANDS } from './brands.js';
import type { NewEvent, ProductRepository, ProductRow } from './repository.js';
import {
  SPEC_FIELDS,
  type CreateProductInput,
  type ListAllProductsQuery,
  type ListProductsQuery,
  type ProductChange,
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

/** A model without a name for the version could not be told from the others, and the reverse groups nothing. */
function requireNamedVersion(model: string | null | undefined, name: string | null | undefined) {
  if (Boolean(model) === Boolean(name)) return;
  const field = model ? 'versionName' : 'model';
  throw new ApiError(400, 'VALIDATION_ERROR', 'The request is not valid', [
    { field, message: 'model and versionName go together' },
  ]);
}

export class ProductService {
  constructor(
    private readonly products: ProductRepository,
    private readonly images: ImageStore,
    private readonly transact: Transact,
    /** Lets modules that hold on to products let go of one, without this module knowing them. */
    private readonly onRemoved: (productId: string) => void,
  ) {}

  list(query: ListProductsQuery) {
    const { rows, total } = this.products.list(query, false);
    return toPage(rows.map(toProductSummary), total, query);
  }

  home(limit: number) {
    const section = (key: string, brand?: string) => ({
      key,
      items: this.products
        .list({ brand, sort: 'newest', page: 1, limit }, false)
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

  related(id: string, limit: number) {
    return { items: this.products.related(this.require(id), limit).map(toProductSummary) };
  }

  brands() {
    return { items: this.products.brands() };
  }

  get(id: string) {
    const row = this.require(id);
    return toProduct(row, this.products.listPhotos(id), this.products.versionsOf(row, false));
  }

  /** For admins: the hidden products too. */
  listAll({ isHidden, ...query }: ListAllProductsQuery) {
    const { rows, total } = this.products.list(query, isHidden);
    return toPage(rows.map(toAdminProductSummary), total, query);
  }

  /** For admins: also a hidden product. */
  getStored(id: string) {
    return this.present(this.requireStored(id));
  }

  async create(admin: UserRow, input: CreateProductInput, image?: Buffer) {
    requireNamedVersion(input.model, input.versionName);
    const now = new Date().toISOString();
    const id = randomUUID();
    const row: ProductRow = {
      id,
      name: input.name,
      name_search: toSearchText(input.name),
      brand: input.brand,
      price: input.price,
      original_price: input.originalPrice ?? null,
      is_hidden: input.isHidden ?? false,
      stock: input.stock,
      model: input.model ?? null,
      version_name: input.versionName ?? null,
      sold: 0,
      rating: 0,
      rating_count: 0,
      image_url: image ? await this.images.save(image) : null,
      specs: JSON.stringify(mergeSpecs(input.specs)),
      created_at: now,
      updated_at: now,
      deleted_at: null,
    };
    this.transact(() => {
      this.products.insert(row);
      this.record(admin, id, 'created', now);
    });
    return this.present(row);
  }

  update(admin: UserRow, id: string, input: UpdateProductInput) {
    return this.present(this.transact(() => this.applyChanges(admin, id, input)));
  }

  private applyChanges(admin: UserRow, id: string, input: UpdateProductInput): ProductRow {
    const current = this.requireStored(id);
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
    const model = input.model === undefined ? current.model : input.model;
    const versionName = input.versionName === undefined ? current.version_name : input.versionName;
    requireNamedVersion(model, versionName);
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
      model,
      version_name: versionName,
      is_hidden: input.isHidden ?? current.is_hidden,
      specs: JSON.stringify(mergeSpecs(input.specs, JSON.parse(current.specs) as Specs)),
      updated_at: new Date().toISOString(),
    };
    this.products.update(row);
    this.recordChanges(admin, current, row);
    return row;
  }

  async replaceImage(admin: UserRow, id: string, image: Buffer) {
    this.requireStored(id);
    const imageUrl = await this.images.save(image);
    // Read again: the product may have changed or gone while the file was written.
    const current = this.transact(() => {
      const row = this.products.findById(id);
      if (!row) return undefined;
      const updated = { ...row, image_url: imageUrl, updated_at: new Date().toISOString() };
      this.products.setImage(id, imageUrl, updated.updated_at);
      this.recordChanges(admin, row, updated);
      return row;
    });
    if (!current) {
      await this.images.remove(imageUrl);
      throw notFound('Product');
    }
    await this.discardImage(current);
    return this.getStored(id);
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
    return this.getStored(id);
  }

  async removePhoto(id: string, photoId: string) {
    this.requireStored(id);
    const photo = this.products.listPhotos(id).find((row) => row.id === photoId);
    if (!photo) throw notFound('Photo');
    this.products.deletePhoto(photoId);
    await this.images.remove(photo.url);
  }

  async remove(admin: UserRow, id: string) {
    const { product, photos } = this.transact(() => {
      const row = this.requireStored(id);
      const gallery = this.products.listPhotos(id);
      for (const photo of gallery) this.products.deletePhoto(photo.id);
      const now = new Date().toISOString();
      this.products.softDelete(id, now);
      this.record(admin, id, 'deleted', now);
      this.onRemoved(id);
      return { product: row, photos: gallery };
    });
    await this.discardImage(product);
    await this.removeImages(photos.map((photo) => photo.url));
  }

  /** Who changed what, also of a product that was deleted. Stock taken by orders is not in it. */
  history(id: string, page: PageRequest) {
    if (!this.products.existed(id)) throw notFound('Product');
    const { rows, total } = this.products.listEvents(id, page);
    return toPage(rows.map(toProductEvent), total, page);
  }

  private recordChanges(admin: UserRow, before: ProductRow, after: ProductRow) {
    const changes = changesBetween(before, after);
    if (changes.length > 0) this.record(admin, after.id, 'changed', after.updated_at, changes);
  }

  private record(
    admin: UserRow,
    productId: string,
    action: NewEvent['action'],
    now: string,
    changes: ProductChange[] = [],
  ) {
    this.products.addEvent({
      product_id: productId,
      user_id: admin.id,
      action,
      changes: JSON.stringify(changes),
      created_at: now,
    });
  }

  /** Whether the shop never had a product, not even one that was deleted. */
  isEmpty(): boolean {
    return !this.products.hasAny();
  }

  /** The product as stored, for rules in other modules. Undefined when customers cannot see it. */
  find(id: string): ProductRow | undefined {
    const row = this.products.findById(id);
    return row?.is_hidden ? undefined : row;
  }

  require(id: string): ProductRow {
    const row = this.find(id);
    if (!row) throw notFound('Product');
    return row;
  }

  private requireStored(id: string): ProductRow {
    const row = this.products.findById(id);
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
    const versions = this.products.versionsOf(row, true);
    return toAdminProduct(row, this.products.listPhotos(row.id), versions);
  }

  private requireRoomForPhoto(id: string) {
    this.requireStored(id);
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
