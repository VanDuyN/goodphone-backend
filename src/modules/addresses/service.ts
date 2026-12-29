import { randomUUID } from 'node:crypto';
import type { Db } from '../../db/index.js';
import { conflict, notFound } from '../../lib/errors.js';
import { AddressRepository, type AddressRow } from './repository.js';
import type { CreateAddressInput, UpdateAddressInput } from './schemas.js';

const MAX_ADDRESSES = 20;

function toAddress(row: AddressRow) {
  return {
    id: row.id,
    label: row.label,
    street: row.street,
    ward: row.ward,
    district: row.district,
    city: row.city,
    isDefault: row.is_default === 1,
  };
}

export class AddressService {
  private readonly addresses: AddressRepository;

  constructor(private readonly db: Db) {
    this.addresses = new AddressRepository(db);
  }

  list(userId: string) {
    return { items: this.addresses.list(userId).map(toAddress) };
  }

  create(userId: string, { isDefault, ...fields }: CreateAddressInput) {
    return this.db
      .transaction(() => {
        const count = this.addresses.list(userId).length;
        if (count >= MAX_ADDRESSES) {
          throw conflict('QUANTITY_LIMIT', `At most ${MAX_ADDRESSES} addresses`);
        }
        const makeDefault = isDefault || count === 0;
        if (makeDefault) this.addresses.clearDefault(userId);
        const row: AddressRow = {
          id: randomUUID(),
          user_id: userId,
          ...fields,
          is_default: makeDefault ? 1 : 0,
          created_at: new Date().toISOString(),
        };
        this.addresses.insert(row);
        return toAddress(row);
      })
      .immediate();
  }

  update(userId: string, id: string, { isDefault, ...fields }: UpdateAddressInput) {
    return this.db
      .transaction(() => {
        const current = this.require(userId, id);
        if (isDefault) this.addresses.clearDefault(userId);
        const row: AddressRow = {
          ...current,
          label: fields.label ?? current.label,
          street: fields.street ?? current.street,
          ward: fields.ward ?? current.ward,
          district: fields.district ?? current.district,
          city: fields.city ?? current.city,
          is_default: isDefault ? 1 : current.is_default,
        };
        this.addresses.update(row);
        return toAddress(row);
      })
      .immediate();
  }

  delete(userId: string, id: string) {
    this.db
      .transaction(() => {
        const removed = this.require(userId, id);
        this.addresses.delete(id);
        const next = this.addresses.list(userId)[0];
        if (removed.is_default && next) this.addresses.update({ ...next, is_default: 1 });
      })
      .immediate();
  }

  private require(userId: string, id: string): AddressRow {
    const row = this.addresses.find(userId, id);
    if (!row) throw notFound('Address');
    return row;
  }
}
