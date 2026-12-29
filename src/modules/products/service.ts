import { randomUUID } from 'node:crypto';
import type { Db } from '../../db/index.js';
import { conflict, notFound } from '../../lib/errors.js';
import type { ImageStore } from '../../lib/images.js';
import { toPage } from '../../lib/pagination.js';
import { toSearchText } from '../../lib/search.js';
import { MAIN_BRANDS, ProductRepository, type ProductRow } from './repository.js';
import {
  SPEC_FIELDS,
  type CreateProductInput,
  type ListProductsQuery,
  type Specs,
  type UpdateProductInput,
} from './schemas.js';

export function toProductSummary(row: ProductRow) {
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

function toProduct(row: ProductRow) {
  return {
    ...toProductSummary(row),
    specs: JSON.parse(row.specs) as Specs,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

/** Always yields every spec field, taking the first value that is set. */
function mergeSpecs(...sources: (Partial<Record<keyof Specs, string | undefined>> | undefined)[]) {
  return Object.fromEntries(
    SPEC_FIELDS.map((field) => [
      field,
      sources.map((source) => source?.[field]).find((value) => value !== undefined) ?? '',
    ]),
  );
}

export class ProductService {
  private readonly products: ProductRepository;

  constructor(
    db: Db,
    private readonly images: ImageStore,
  ) {
    this.products = new ProductRepository(db);
  }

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
    return toProduct(this.require(id));
  }

  async create(input: CreateProductInput, image?: Buffer) {
    const now = new Date().toISOString();
    const row: ProductRow = {
      id: randomUUID(),
      name: input.name,
      name_search: toSearchText(input.name),
      brand: input.brand,
      price: input.price,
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
    return toProduct(row);
  }

  update(id: string, input: UpdateProductInput) {
    const current = this.require(id);
    if (input.expectedStock !== undefined && input.expectedStock !== current.stock) {
      throw conflict('STOCK_CHANGED', `The stock is now ${current.stock}; load the product again`);
    }
    const name = input.name ?? current.name;
    const row: ProductRow = {
      ...current,
      name,
      name_search: toSearchText(name),
      brand: input.brand ?? current.brand,
      price: input.price ?? current.price,
      stock: input.stock ?? current.stock,
      specs: JSON.stringify(mergeSpecs(input.specs, JSON.parse(current.specs) as Specs)),
      updated_at: new Date().toISOString(),
    };
    this.products.update(row);
    return toProduct(row);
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

  async remove(id: string) {
    const product = this.require(id);
    this.products.softDelete(id, new Date().toISOString());
    await this.discardImage(product);
  }

  private async discardImage({ id, image_url }: ProductRow) {
    if (image_url && !this.products.isImageInOrders(id, image_url)) {
      await this.images.remove(image_url);
    }
  }

  private require(id: string): ProductRow {
    const row = this.products.findById(id);
    if (!row) throw notFound('Product');
    return row;
  }
}
