import type { AddressRow } from './repository.js';
import type { Address } from './schemas.js';

export function toAddress(row: AddressRow): Address {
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
