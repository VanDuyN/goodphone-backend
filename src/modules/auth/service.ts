import { createHash, randomBytes, randomUUID } from 'node:crypto';
import jwt from 'jsonwebtoken';
import type { Config } from '../../config.js';
import type { Db } from '../../db/index.js';
import { ApiError, conflict, unauthorized } from '../../lib/errors.js';
import { hashPassword, verifyPassword } from '../../lib/password.js';
import { OrderRepository } from '../orders/repository.js';
import { ReviewRepository } from '../reviews/repository.js';
import { UserRepository, type UserRow } from './repository.js';
import type {
  ChangePasswordInput,
  LoginInput,
  RegisterInput,
  UpdateProfileInput,
} from './schemas.js';

const ISSUER = 'goodphone-backend';
const ALGORITHM = 'HS256';

const hashToken = (token: string) => createHash('sha256').update(token).digest('hex');

export function toUser(row: UserRow) {
  return {
    id: row.id,
    email: row.email,
    firstName: row.first_name,
    lastName: row.last_name,
    phone: row.phone,
    role: row.role,
    createdAt: row.created_at,
  };
}

export class AuthService {
  private readonly users: UserRepository;
  private readonly orders: OrderRepository;
  private readonly reviews: ReviewRepository;
  private decoyHash: Promise<string> | undefined;

  constructor(
    private readonly db: Db,
    private readonly config: Config,
  ) {
    this.users = new UserRepository(db);
    this.orders = new OrderRepository(db);
    this.reviews = new ReviewRepository(db);
  }

  async register(input: RegisterInput) {
    if (this.users.findByEmail(input.email)) throw this.emailTaken();
    const now = new Date().toISOString();
    const user: UserRow = {
      id: randomUUID(),
      email: input.email,
      password_hash: await hashPassword(input.password),
      first_name: input.firstName,
      last_name: input.lastName,
      phone: input.phone,
      role: 'customer',
      token_version: 0,
      created_at: now,
      updated_at: now,
    };
    // Two registrations can pass the check above while hashing; the unique index decides.
    if (!this.users.insert(user)) throw this.emailTaken();
    return this.openSession(user);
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
    return this.openSession(current);
  }

  refresh(refreshToken: string) {
    const hash = hashToken(refreshToken);
    const now = new Date().toISOString();

    const session = this.db
      .transaction(() => {
        const stored = this.users.findRefreshToken(hash);
        if (!stored || stored.expires_at <= now) return undefined;
        if (stored.used_at) {
          // A used token coming back means two parties hold it. End the whole sign-in.
          this.users.deleteRefreshFamily(stored.family_id);
          return undefined;
        }
        const user = this.users.findById(stored.user_id);
        if (!user) return undefined;
        this.users.markRefreshTokenUsed(hash, now);
        return this.openSession(user, stored.family_id);
      })
      .immediate();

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
      payload = jwt.verify(accessToken, this.config.jwtSecret, {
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

  updateProfile(user: UserRow, input: UpdateProfileInput) {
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

  async changePassword(user: UserRow, input: ChangePasswordInput) {
    if (!(await verifyPassword(input.currentPassword, user.password_hash))) {
      throw this.invalidCredentials();
    }
    const hash = await hashPassword(input.newPassword);
    this.db.transaction(() => {
      // Of two changes made at once from the same old password, only the first one counts.
      if (this.users.findById(user.id)?.password_hash !== user.password_hash) {
        throw this.invalidCredentials();
      }
      this.users.updatePassword(user.id, hash, new Date().toISOString());
      this.users.deleteRefreshTokensOfUser(user.id);
    })();
  }

  async deleteAccount(user: UserRow, password: string) {
    if (user.role === 'admin') {
      throw new ApiError(403, 'FORBIDDEN', 'An admin account cannot be deleted in the app');
    }
    if (!(await verifyPassword(password, user.password_hash))) throw this.invalidCredentials();
    this.db
      .transaction(() => {
        if (this.users.findById(user.id)?.password_hash !== user.password_hash) {
          throw this.invalidCredentials();
        }
        if (this.orders.countOpen(user.id) > 0) {
          throw conflict('ORDERS_IN_PROGRESS', 'Finish or cancel every order first');
        }
        this.orders.removePersonalData(user.id);
        this.reviews.deleteAllByUser(user.id);
        this.users.delete(user.id);
      })
      .immediate();
  }

  private openSession(user: UserRow, familyId: string = randomUUID()) {
    const now = Date.now();
    const refreshToken = randomBytes(32).toString('base64url');
    this.users.deleteExpiredRefreshTokens(new Date(now).toISOString());
    this.users.insertRefreshToken({
      token_hash: hashToken(refreshToken),
      user_id: user.id,
      family_id: familyId,
      expires_at: new Date(now + this.config.refreshTokenTtlDays * 86_400_000).toISOString(),
    });
    const accessToken = jwt.sign({ ver: user.token_version }, this.config.jwtSecret, {
      algorithm: ALGORITHM,
      issuer: ISSUER,
      subject: user.id,
      expiresIn: this.config.accessTokenTtlSeconds,
    });
    return {
      user: toUser(user),
      accessToken,
      refreshToken,
      expiresIn: this.config.accessTokenTtlSeconds,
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
