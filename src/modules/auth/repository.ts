import { and, eq, isNull, lte, sql } from 'drizzle-orm';
import type { Queries } from '../../db/index.js';
import { refreshTokens, users } from '../../db/schema.js';

export type UserRow = typeof users.$inferSelect;
export type Role = UserRow['role'];
export type RefreshTokenRow = typeof refreshTokens.$inferSelect;

export class UserRepository {
  constructor(private readonly db: Queries) {}

  findById(id: string): UserRow | undefined {
    return this.db.select().from(users).where(eq(users.id, id)).get();
  }

  findByEmail(email: string): UserRow | undefined {
    return this.db.select().from(users).where(eq(users.email, email)).get();
  }

  /** Returns false when the email is already registered. */
  insert(user: UserRow): boolean {
    const result = this.db
      .insert(users)
      .values(user)
      .onConflictDoNothing({ target: users.email })
      .run();
    return result.changes === 1;
  }

  updateProfile({
    id,
    first_name,
    last_name,
    phone,
    updated_at,
  }: Pick<UserRow, 'id' | 'first_name' | 'last_name' | 'phone' | 'updated_at'>) {
    this.db
      .update(users)
      .set({ first_name, last_name, phone, updated_at })
      .where(eq(users.id, id))
      .run();
  }

  /** Returns false when another account has the email. */
  updateEmail(id: string, email: string, now: string): boolean {
    const taken = this.findByEmail(email);
    if (taken && taken.id !== id) return false;
    this.db.update(users).set({ email, updated_at: now }).where(eq(users.id, id)).run();
    return true;
  }

  /** Raising token_version makes every access token issued so far invalid. */
  updatePassword(id: string, passwordHash: string, now: string) {
    this.db
      .update(users)
      .set({
        password_hash: passwordHash,
        token_version: sql`${users.token_version} + 1`,
        updated_at: now,
      })
      .where(eq(users.id, id))
      .run();
  }

  /** An account that is blocked already keeps its first date. */
  block(id: string, now: string) {
    this.db
      .update(users)
      .set({ blocked_at: now, token_version: sql`${users.token_version} + 1` })
      .where(and(eq(users.id, id), isNull(users.blocked_at)))
      .run();
  }

  unblock(id: string) {
    this.db.update(users).set({ blocked_at: null }).where(eq(users.id, id)).run();
  }

  /** Sign-ins, cart, addresses, favourites and reviews go with it. Orders have to be let go first. */
  delete(id: string) {
    this.db.delete(users).where(eq(users.id, id)).run();
  }

  insertRefreshToken(token: Omit<RefreshTokenRow, 'used_at'>) {
    this.db.insert(refreshTokens).values(token).run();
  }

  findRefreshToken(hash: string): RefreshTokenRow | undefined {
    return this.db.select().from(refreshTokens).where(eq(refreshTokens.token_hash, hash)).get();
  }

  markRefreshTokenUsed(hash: string, now: string) {
    this.db
      .update(refreshTokens)
      .set({ used_at: now })
      .where(eq(refreshTokens.token_hash, hash))
      .run();
  }

  deleteRefreshFamily(familyId: string) {
    this.db.delete(refreshTokens).where(eq(refreshTokens.family_id, familyId)).run();
  }

  deleteRefreshTokensOfUser(userId: string) {
    this.db.delete(refreshTokens).where(eq(refreshTokens.user_id, userId)).run();
  }

  deleteExpiredRefreshTokens(now: string) {
    this.db.delete(refreshTokens).where(lte(refreshTokens.expires_at, now)).run();
  }
}
