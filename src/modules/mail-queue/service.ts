import { randomUUID } from 'node:crypto';
import type { Logger } from 'pino';
import type { Mail, SendMail } from '../../lib/mailer.js';
import type { MailRepository, MailRow } from './repository.js';

const MINUTE = 60_000;
const LONGEST_WAIT = 60 * MINUTE;
/** News about an order that is older than this only confuses. */
const GIVE_UP_AFTER = 24 * 60 * MINUTE;

const later = (from: Date, ms: number) => new Date(from.getTime() + ms).toISOString();

/**
 * Mails wait in the database until the mail server has taken them. They are saved in the same
 * transaction as the change they tell about, so one is there exactly when the other is, and a mail
 * server that is down or a restart loses nothing. If the server dies between sending a mail and
 * noting it, that mail goes out twice.
 */
export class MailQueue {
  private running: Promise<void> | undefined;
  private timer: NodeJS.Timeout | undefined;
  private stopped = false;

  constructor(
    private readonly mails: MailRepository,
    /** Undefined when this server has no way to send mail. */
    private readonly sendMail: SendMail | undefined,
    private readonly logger: Logger,
  ) {}

  /**
   * To be called inside the transaction of the change that the mail is about. `userId` is the
   * account it goes to, which takes it along when it is deleted; null for a mail to the shop.
   */
  add(userId: string | null, mail: Mail) {
    if (!this.sendMail) return;
    const now = new Date().toISOString();
    this.mails.insert({
      id: randomUUID(),
      user_id: userId,
      recipient: mail.to,
      subject: mail.subject,
      body: mail.text,
      tries: 0,
      try_at: now,
      created_at: now,
    });
    // Transactions do not wait for anything, so this one is over by then.
    setImmediate(() => void this.deliver());
  }

  /** Also tries again what could not be sent before, now and once a minute. */
  start() {
    void this.deliver();
    this.timer = setInterval(() => void this.deliver(), MINUTE).unref();
  }

  /** Waits for the mail that is being sent. The others stay for the next start. */
  async stop() {
    this.stopped = true;
    clearInterval(this.timer);
    await this.running;
  }

  /** Sends what is due, one mail at a time. */
  deliver(): Promise<void> {
    this.running ??= this.sendDue()
      .catch((error: unknown) => {
        this.logger.error({ err: error }, 'mail queue stopped early');
      })
      .finally(() => {
        this.running = undefined;
      });
    return this.running;
  }

  private async sendDue() {
    if (!this.sendMail) return;
    for (;;) {
      const mail = this.stopped ? undefined : this.mails.nextDue(new Date().toISOString());
      if (!mail) return;
      try {
        await this.sendMail({ to: mail.recipient, subject: mail.subject, text: mail.body });
        this.mails.delete(mail.id);
      } catch (error) {
        this.tryLater(mail, error);
      }
    }
  }

  private tryLater(mail: MailRow, error: unknown) {
    const now = new Date();
    const tries = mail.tries + 1;
    const about = { err: error, mailId: mail.id, tries };
    if (mail.created_at < later(now, -GIVE_UP_AFTER)) {
      this.mails.delete(mail.id);
      this.logger.error(about, 'mail given up');
      return;
    }
    this.mails.postpone(mail.id, tries, later(now, Math.min(2 ** tries * MINUTE, LONGEST_WAIT)));
    this.logger.warn(about, 'mail not sent, will be tried again');
  }
}
