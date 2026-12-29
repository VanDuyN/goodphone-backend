import { createHash, randomBytes, randomUUID } from 'node:crypto';
import jwt from 'jsonwebtoken';
import type { Config } from '../../config.js';
import type { Transact } from '../../db/index.js';
import { ApiError, conflict, unauthorized } from '../../lib/errors.js';
import { hashPassword, verifyPassword } from '../../lib/password.js';
import { toUser } from './presenter.js';
import type { Role, UserRepository, UserRow } from './repository.js';
import type {
  PasswordChange,
  LoginInput,
  Session,
  RegisterInput,
  ProfileChanges,
} from './schemas.js';

const ISSUER = 'goodphone-backend';
const ALGORITHM = 'HS256';

/**
 * A phone that loses its connection may never see the answer to a refresh and asks again with the
 * old token. For this long that counts as a retry instead of a stolen token.
 */
const REFRESH_RETRY_MS = 30_000;

const hashToken = (token: string) => createHash('sha256').update(token).digest('hex');

type TokenSettings = Pick<Config, 'jwtSecret' | 'accessTokenTtlSeconds' | 'refreshTokenTtlDays'>;

export class AuthService {
  private decoyHash: Promise<string> | undefined;

  constructor(
    private readonly users: UserRepository,
    private readonly transact: Transact,
    private readonly settings: TokenSettings,
  ) {}

  async register(input: RegisterInput) {
    if (this.users.findByEmail(input.email)) throw this.emailTaken();
    // Two registrations can pass the check above while hashing; the unique index decides.
    const user = await this.createAccount(input, 'customer');
    if (!user) throw this.emailTaken();
    return this.openSession(user);
  }

  /** Returns undefined, and changes nothing, when the email is already registered. */
  async createAccount(input: RegisterInput, role: Role): Promise<UserRow | undefined> {
    const now = new Date().toISOString();
    const user: UserRow = {
      id: randomUUID(),
      email: input.email,
      password_hash: await hashPassword(input.password),
      first_name: input.firstName,
      last_name: input.lastName,
      phone: input.phone,
      role,
      token_version: 0,
      created_at: now,
      updated_at: now,
      blocked_at: null,
    };
    return this.users.insert(user) ? user : undefined;
  }

  findById(id: string): UserRow | undefined {
    return this.users.findById(id);
  }

  findByEmail(email: string): UserRow | undefined {
    return this.users.findByEmail(email);
  }

  async login(input: LoginInput) {
    const user = this.users.findByEmail(input.email);
    // Hash even when the account does not exist, so response time does not reveal it.
    const hash = user?.password_hash ?? (await this.getDecoyHash());
    const matches = await verifyPassword(input.password, hash);
    if (!user || !matches) throw this.invalidCredentials();
    // The password may have changed while the hash was computed; that ends every sign-in.
    const current = this.users.findById(user.id);
    if (current?.password_hash !== hash) throw this.invalidCredentials();
    // Said only to someone who knows the password.
    if (current.blocked_at) {
      throw new ApiError(403, 'ACCOUNT_BLOCKED', 'The shop has blocked this account');
    }
    return this.openSession(current);
  }

  refresh(refreshToken: string) {
    const hash = hashToken(refreshToken);
    const now = new Date().toISOString();

    const session = this.transact(() => {
      const stored = this.users.findRefreshToken(hash);
      if (!stored || stored.expires_at <= now) return undefined;
      if (stored.used_at && !this.isRetry(stored.used_at)) {
        // A used token coming back later means two parties hold it. End the whole sign-in.
        this.users.deleteRefreshFamily(stored.family_id);
        return undefined;
      }
      const user = this.users.findById(stored.user_id);
      if (!user) return undefined;
      // The first use counts, so retrying does not stretch the time for it.
      if (!stored.used_at) this.users.markRefreshTokenUsed(hash, now);
      return this.openSession(user, stored.family_id);
    });

    if (!session) throw unauthorized('INVALID_REFRESH_TOKEN', 'Sign in again');
    return session;
  }

  logout(refreshToken: string) {
    const stored = this.users.findRefreshToken(hashToken(refreshToken));
    if (stored) this.users.deleteRefreshFamily(stored.family_id);
  }

  /** Resolves an access token to the account as it is in the database now. */
  authenticate(accessToken: string): UserRow {
    let payload: string | jwt.JwtPayload;
    try {
      payload = jwt.verify(accessToken, this.settings.jwtSecret, {
        algorithms: [ALGORITHM],
        issuer: ISSUER,
      });
    } catch (error) {
      if (error instanceof jwt.TokenExpiredError) {
        throw unauthorized('TOKEN_EXPIRED', 'The access token has expired');
      }
      throw unauthorized();
    }
    if (typeof payload === 'string' || !payload.sub) throw unauthorized();
    const user = this.users.findById(payload.sub);
    if (!user || payload.ver !== user.token_version) throw unauthorized();
    return user;
  }

  updateProfile(user: UserRow, input: ProfileChanges) {
    const updated: UserRow = {
      ...user,
      first_name: input.firstName ?? user.first_name,
      last_name: input.lastName ?? user.last_name,
      phone: input.phone ?? user.phone,
      updated_at: new Date().toISOString(),
    };
    this.users.updateProfile(updated);
    return toUser(updated);
  }

  requireFreeEmail(email: string) {
    if (this.users.findByEmail(email)) throw this.emailTaken();
  }

  /** For use inside a transaction, once the new address is proven. */
  changeEmail(userId: string, email: string) {
    if (!this.users.updateEmail(userId, email, new Date().toISOString())) throw this.emailTaken();
  }

  async changePassword(user: UserRow, input: PasswordChange) {
    await this.checkPassword(user, input.currentPassword);
    const hash = await hashPassword(input.newPassword);
    this.transact(() => {
      // Of two changes made at once from the same old password, only the first one counts.
      this.requireSamePassword(user);
      this.setPassword(user.id, hash);
    });
  }

  /** For someone who proved to own the account in another way than with the old password. */
  async replacePassword(userId: string, newPassword: string) {
    const hash = await hashPassword(newPassword);
    this.transact(() => {
      this.setPassword(userId, hash);
    });
  }

  async checkPassword(user: UserRow, password: string) {
    if (!(await verifyPassword(password, user.password_hash))) throw this.invalidCredentials();
  }

  /** For use inside a transaction, after `checkPassword`: checking a password takes a while. */
  requireSamePassword(user: UserRow) {
    if (this.users.findById(user.id)?.password_hash !== user.password_hash) {
      throw this.invalidCredentials();
    }
  }

  /** Ends every sign-in too, so the next request with an old token already fails. */
  block(userId: string) {
    this.transact(() => {
      this.users.block(userId, new Date().toISOString());
      this.users.deleteRefreshTokensOfUser(userId);
    });
  }

  unblock(userId: string) {
    this.users.unblock(userId);
  }

  /** Orders have to be let go first; `AccountService` takes care of the whole account. */
  deleteUser(userId: string) {
    this.users.delete(userId);
  }

  private isRetry(usedAt: string) {
    return Date.now() - Date.parse(usedAt) <= REFRESH_RETRY_MS;
  }

  /** Ends every sign-in of the account as well. */
  private setPassword(userId: string, hash: string) {
    this.users.updatePassword(userId, hash, new Date().toISOString());
    this.users.deleteRefreshTokensOfUser(userId);
  }

  private openSession(user: UserRow, familyId: string = randomUUID()): Session {
    const now = Date.now();
    const refreshToken = randomBytes(32).toString('base64url');
    this.users.deleteExpiredRefreshTokens(new Date(now).toISOString());
    this.users.insertRefreshToken({
      token_hash: hashToken(refreshToken),
      user_id: user.id,
      family_id: familyId,
      expires_at: new Date(now + this.settings.refreshTokenTtlDays * 86_400_000).toISOString(),
    });
    const accessToken = jwt.sign({ ver: user.token_version }, this.settings.jwtSecret, {
      algorithm: ALGORITHM,
      issuer: ISSUER,
      subject: user.id,
      expiresIn: this.settings.accessTokenTtlSeconds,
    });
    return {
      user: toUser(user),
      accessToken,
      refreshToken,
      expiresIn: this.settings.accessTokenTtlSeconds,
    };
  }

  private getDecoyHash() {
    this.decoyHash ??= hashPassword(randomBytes(16).toString('hex'));
    return this.decoyHash;
  }

  private emailTaken() {
    return conflict('EMAIL_TAKEN', 'This email is already registered');
  }

  private invalidCredentials() {
    return unauthorized('INVALID_CREDENTIALS', 'The email or password is wrong');
  }
}
