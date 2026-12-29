import type { Transact } from '../../db/index.js';
import { ApiError } from '../../lib/errors.js';
import type { AuthService, UserRow } from '../auth/index.js';
import type { OrderService } from '../orders/index.js';
import type { ReviewService } from '../reviews/index.js';

/** Closing an account concerns several modules, so it stands above them. */
export class AccountService {
  constructor(
    private readonly auth: AuthService,
    private readonly orders: OrderService,
    private readonly reviews: ReviewService,
    private readonly transact: Transact,
  ) {}

  async delete(user: UserRow, password: string) {
    if (user.role === 'admin') {
      throw new ApiError(403, 'FORBIDDEN', 'An admin account cannot be deleted in the app');
    }
    await this.auth.checkPassword(user, password);
    this.transact(() => {
      this.auth.requireSamePassword(user);
      this.orders.forgetCustomer(user.id);
      this.reviews.removeAllOf(user.id);
      this.auth.deleteUser(user.id);
    });
  }
}
