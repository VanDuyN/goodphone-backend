import type { Db } from '../../db/index.js';

export interface AddressRow {
  id: string;
  user_id: string;
  label: string;
  street: string;
  ward: string;
  district: string;
  city: string;
  is_default: 0 | 1;
  created_at: string;
}

export class AddressRepository {
  constructor(private readonly db: Db) {}

  /** The default first, then the most recent. */
  list(userId: string): AddressRow[] {
    return this.db
      .prepare<[string], AddressRow>(
        `SELECT * FROM addresses WHERE user_id = ?
         ORDER BY is_default DESC, created_at DESC, rowid DESC`,
      )
      .all(userId);
  }

  find(userId: string, id: string): AddressRow | undefined {
    return this.db
      .prepare<[string, string], AddressRow>('SELECT * FROM addresses WHERE id = ? AND user_id = ?')
      .get(id, userId);
  }

  insert(row: AddressRow) {
    this.db
      .prepare(
        `INSERT INTO addresses (id, user_id, label, street, ward, district, city, is_default,
                                created_at)
         VALUES (@id, @user_id, @label, @street, @ward, @district, @city, @is_default,
                 @created_at)`,
      )
      .run(row);
  }

  update(row: AddressRow) {
    this.db
      .prepare(
        `UPDATE addresses SET label = @label, street = @street, ward = @ward,
                              district = @district, city = @city, is_default = @is_default
         WHERE id = @id`,
      )
      .run(row);
  }

  delete(id: string) {
    this.db.prepare('DELETE FROM addresses WHERE id = ?').run(id);
  }

  clearDefault(userId: string) {
    this.db.prepare('UPDATE addresses SET is_default = 0 WHERE user_id = ?').run(userId);
  }
}
