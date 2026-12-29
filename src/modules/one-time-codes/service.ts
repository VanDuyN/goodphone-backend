import { createHmac, randomInt, timingSafeEqual } from 'node:crypto';
import type { Transact } from '../../db/index.js';
import type { OneTimeCodeRepository, Purpose } from './repository.js';

const MINUTE = 60_000;
const MAX_ATTEMPTS = 5;
export const CODE_LIFETIME_MINUTES = 15;

/** Codes that are mailed to somebody to prove that the mailbox is theirs. */
export class OneTimeCodes {
  constructor(
    private readonly codes: OneTimeCodeRepository,
    private readonly transact: Transact,
    private readonly secret: string,
  ) {}

  /**
   * Undefined when the last code is less than a minute old: whoever keeps asking must not fill the
   * mailbox, nor get five new guesses each time.
   */
  issue(userId: string, purpose: Purpose): string | undefined {
    const now = Date.now();
    const previous = this.codes.find(userId, purpose);
    if (previous && Date.parse(previous.created_at) > now - MINUTE) return undefined;

    const code = String(randomInt(10 ** 8)).padStart(8, '0');
    this.codes.save({
      user_id: userId,
      purpose,
      code_hash: this.hash(userId, purpose, code),
      attempts: 0,
      created_at: new Date(now).toISOString(),
      expires_at: new Date(now + CODE_LIFETIME_MINUTES * MINUTE).toISOString(),
    });
    return code;
  }

  /** Whether the code is right. It is gone afterwards, so two requests cannot share it. */
  use(userId: string, purpose: Purpose, code: string): boolean {
    return this.transact(() => {
      const row = this.codes.find(userId, purpose);
      if (!row || row.attempts >= MAX_ATTEMPTS) return false;
      if (row.expires_at <= new Date().toISOString()) return false;
      const expected = Buffer.from(row.code_hash);
      if (!timingSafeEqual(expected, Buffer.from(this.hash(userId, purpose, code)))) {
        this.codes.countAttempt(userId, purpose);
        return false;
      }
      this.codes.delete(userId, purpose);
      return true;
    });
  }

  /** Keyed, because eight digits are quickly tried out on a stolen database. */
  private hash(userId: string, purpose: Purpose, code: string) {
    return createHmac('sha256', this.secret).update(`${purpose}:${userId}:${code}`).digest('hex');
  }
}
