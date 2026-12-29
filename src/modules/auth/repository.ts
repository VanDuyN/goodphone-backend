import type { Db } from '../../db/index.js';

export type Role = 'customer' | 'admin';

export interface UserRow {
  id: string;
  email: string;
  password_hash: string;
  first_name: string;
  last_name: string;
  phone: string;
  role: Role;
  token_version: number;
  created_at: string;
  updated_at: string;
}

export interface RefreshTokenRow {
  token_hash: string;
  user_id: string;
  family_id: string;
  expires_at: string;
  used_at: string | null;
}

export class UserRepository {
  constructor(private readonly db: Db) {}

  findById(id: string): UserRow | undefined {
    return this.db.prepare<[string], UserRow>('SELECT * FROM users WHERE id = ?').get(id);
  }

  findByEmail(email: string): UserRow | undefined {
    return this.db.prepare<[string], UserRow>('SELECT * FROM users WHERE email = ?').get(email);
  }

  /** Returns false when the email is already registered. */
  insert(user: UserRow): boolean {
    const result = this.db
      .prepare(
        `INSERT INTO users (id, email, password_hash, first_name, last_name, phone, role,
                            token_version, created_at, updated_at)
         VALUES (@id, @email, @password_hash, @first_name, @last_name, @phone, @role,
                 @token_version, @created_at, @updated_at)
         ON CONFLICT (email) DO NOTHING`,
      )
      .run(user);
    return result.changes === 1;
  }

  updateProfile(user: Pick<UserRow, 'id' | 'first_name' | 'last_name' | 'phone' | 'updated_at'>) {
    this.db
      .prepare(
        `UPDATE users SET first_name = @first_name, last_name = @last_name, phone = @phone,
                          updated_at = @updated_at
         WHERE id = @id`,
      )
      .run(user);
  }

  /** Raising token_version makes every access token issued so far invalid. */
  updatePassword(id: string, passwordHash: string, now: string) {
    this.db
      .prepare(
        `UPDATE users SET password_hash = ?, token_version = token_version + 1, updated_at = ?
         WHERE id = ?`,
      )
      .run(passwordHash, now, id);
  }

  /** Sign-ins, cart, addresses, favourites and reviews go with it. Orders have to be let go first. */
  delete(id: string) {
    this.db.prepare('DELETE FROM users WHERE id = ?').run(id);
  }

  insertRefreshToken(token: Omit<RefreshTokenRow, 'used_at'>) {
    this.db
      .prepare(
        `INSERT INTO refresh_tokens (token_hash, user_id, family_id, expires_at)
         VALUES (@token_hash, @user_id, @family_id, @expires_at)`,
      )
      .run(token);
  }

  findRefreshToken(hash: string): RefreshTokenRow | undefined {
    return this.db
      .prepare<[string], RefreshTokenRow>('SELECT * FROM refresh_tokens WHERE token_hash = ?')
      .get(hash);
  }

  markRefreshTokenUsed(hash: string, now: string) {
    this.db.prepare('UPDATE refresh_tokens SET used_at = ? WHERE token_hash = ?').run(now, hash);
  }

  deleteRefreshFamily(familyId: string) {
    this.db.prepare('DELETE FROM refresh_tokens WHERE family_id = ?').run(familyId);
  }

  deleteRefreshTokensOfUser(userId: string) {
    this.db.prepare('DELETE FROM refresh_tokens WHERE user_id = ?').run(userId);
  }

  deleteExpiredRefreshTokens(now: string) {
    this.db.prepare('DELETE FROM refresh_tokens WHERE expires_at <= ?').run(now);
  }
}
