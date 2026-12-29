import type { Transact } from '../../db/index.js';
import { ApiError, conflict, notFound } from '../../lib/errors.js';
import { toPage } from '../../lib/pagination.js';
import { dayOf } from '../../lib/vietnam-time.js';
import { toDiscount } from './presenter.js';
import type { DiscountRepository, DiscountRow } from './repository.js';
import type { CreateDiscountInput, ListDiscountsQuery, UpdateDiscountInput } from './schemas.js';

const notValid = (reason: string) => conflict('DISCOUNT_NOT_VALID', reason);

function checkLimits(row: DiscountRow): DiscountRow {
  const wrong = (field: string, message: string) =>
    new ApiError(400, 'VALIDATION_ERROR', 'The request is not valid', [{ field, message }]);
  if (row.kind === 'amount' && row.max_amount !== null) {
    throw wrong('maxAmount', 'Only for a percentage');
  }
  if (row.starts_on && row.ends_on && row.ends_on < row.starts_on) {
    throw wrong('endsOn', 'Must not be before startsOn');
  }
  return row;
}

/** Somebody with an account. A guest has none, and cannot be told apart from another guest. */
export interface Buyer {
  hasUsed: (code: string) => boolean;
}

export class DiscountService {
  constructor(
    private readonly discounts: DiscountRepository,
    private readonly transact: Transact,
  ) {}

  list(query: ListDiscountsQuery) {
    const { rows, total } = this.discounts.list(query);
    return toPage(rows.map(toDiscount), total, query);
  }

  create(input: CreateDiscountInput) {
    const row = checkLimits({
      code: input.code,
      kind: input.kind,
      value: input.value,
      max_amount: input.maxAmount,
      min_subtotal: input.minSubtotal,
      starts_on: input.startsOn,
      ends_on: input.endsOn,
      max_uses: input.maxUses,
      times_used: 0,
      is_active: input.isActive,
      created_at: new Date().toISOString(),
      once_per_customer: input.oncePerCustomer,
    });
    this.transact(() => {
      if (this.discounts.find(row.code)) {
        throw conflict('DISCOUNT_EXISTS', 'There is already a code with this name');
      }
      this.discounts.insert(row);
    });
    return toDiscount(row);
  }

  update(code: string, input: UpdateDiscountInput) {
    return this.transact(() => {
      const row = this.discounts.find(code.toUpperCase());
      if (!row) throw notFound('Discount');
      const updated = checkLimits({
        ...row,
        max_amount: input.maxAmount === undefined ? row.max_amount : input.maxAmount,
        min_subtotal: input.minSubtotal ?? row.min_subtotal,
        starts_on: input.startsOn === undefined ? row.starts_on : input.startsOn,
        ends_on: input.endsOn === undefined ? row.ends_on : input.endsOn,
        max_uses: input.maxUses === undefined ? row.max_uses : input.maxUses,
        once_per_customer: input.oncePerCustomer ?? row.once_per_customer,
        is_active: input.isActive ?? row.is_active,
      });
      this.discounts.updateLimits(updated);
      return toDiscount(updated);
    });
  }

  /** What the code takes off goods worth `subtotal` today. Throws when it cannot be used. */
  amountFor(code: string, subtotal: number, buyer: Buyer | undefined): number {
    const row = this.discounts.find(code);
    const today = dayOf(new Date());
    // A code that is switched off or announced for later gives nothing away about itself.
    if (!row?.is_active || (row.starts_on && today < row.starts_on)) {
      throw notValid('There is no such discount code');
    }
    if (row.ends_on && today > row.ends_on) throw notValid('This discount code has ended');
    if (row.max_uses !== null && row.times_used >= row.max_uses) {
      throw notValid('This discount code is used up');
    }
    if (row.once_per_customer) {
      if (!buyer) throw notValid('Sign in to use this discount code');
      if (buyer.hasUsed(code)) throw notValid('You have already used this discount code');
    }
    if (subtotal < row.min_subtotal) {
      throw conflict('DISCOUNT_BELOW_MINIMUM', `For orders from ${row.min_subtotal}`, [
        { field: 'discountCode', message: `Goods for at least ${row.min_subtotal}` },
      ]);
    }
    const amount =
      row.kind === 'amount'
        ? row.value
        : Math.min(Math.floor((subtotal * row.value) / 100), row.max_amount ?? Infinity);
    return Math.min(amount, subtotal);
  }

  countUse(code: string) {
    this.discounts.addUses(code, 1);
  }

  /** After an order is cancelled, somebody else can use the code. */
  giveBack(code: string) {
    this.discounts.addUses(code, -1);
  }
}
