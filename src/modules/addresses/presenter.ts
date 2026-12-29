import type { AddressRow } from './repository.js';

export function toAddress(row: AddressRow) {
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
