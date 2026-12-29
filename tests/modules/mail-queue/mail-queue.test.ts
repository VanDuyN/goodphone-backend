import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createQueries, createTransact, openDatabase, type Db } from '../../../src/db/index.js';
import { createLogger } from '../../../src/lib/logger.js';
import type { SendMail } from '../../../src/lib/mailer.js';
import { MailRepository } from '../../../src/modules/mail-queue/repository.js';
import { MailQueue } from '../../../src/modules/mail-queue/service.js';

const MINUTE = 60_000;
const mail = { to: 'lan@example.com', subject: 'Hello', text: 'Your order is here' };

let db: Db;
let queue: MailQueue;
const sendMail = vi.fn<SendMail>();

const newQueue = (send: SendMail | undefined = sendMail) =>
  new MailQueue(new MailRepository(createQueries(db)), send, createLogger('silent'));
const waiting = () => db.prepare('SELECT COUNT(*) FROM mails').pluck().get();
/** As much time goes by, and with it the once-a-minute look at the queue. */
const pass = (ms: number) => vi.advanceTimersByTimeAsync(ms);

beforeEach(() => {
  vi.useFakeTimers({ now: new Date('2026-12-30T02:00:00Z') });
  sendMail.mockReset().mockResolvedValue(undefined);
  db = openDatabase(':memory:');
  db.exec(`INSERT INTO users (id, email, password_hash, first_name, last_name, phone, role, created_at, updated_at)
    VALUES ('lan', 'lan@example.com', '', 'Lan', '', '', 'customer', '', '')`);
  queue = newQueue();
});

afterEach(async () => {
  await queue.stop();
  vi.useRealTimers();
});

it('sends a mail once and forgets it', async () => {
  queue.add('lan', mail);
  expect(sendMail).not.toHaveBeenCalled();
  await pass(0);
  expect(sendMail).toHaveBeenCalledExactlyOnceWith(mail);
  expect(waiting()).toBe(0);
});

it('sends nothing for a change that was not saved', async () => {
  const transact = createTransact(db);
  expect(() =>
    transact(() => {
      queue.add('lan', mail);
      throw new Error('undone');
    }),
  ).toThrow('undone');
  await pass(0);
  expect(sendMail).not.toHaveBeenCalled();
});

it('tries again, less and less often, and gives up after a day', async () => {
  sendMail.mockRejectedValue(new Error('the mail server is down'));
  queue.start();
  queue.add('lan', mail);
  await pass(0);
  expect(sendMail).toHaveBeenCalledTimes(1);
  await pass(1 * MINUTE);
  expect(sendMail).toHaveBeenCalledTimes(1);
  await pass(2 * MINUTE);
  expect(sendMail).toHaveBeenCalledTimes(2);
  await pass(26 * 60 * MINUTE);
  expect(waiting()).toBe(0);
  expect(sendMail.mock.calls.length).toBeLessThan(35);
});

it('does not let one bad address hold up the others', async () => {
  sendMail.mockRejectedValueOnce(new Error('no such mailbox'));
  queue.add('lan', mail);
  queue.add('lan', { ...mail, subject: 'Second' });
  await pass(0);
  expect(sendMail).toHaveBeenCalledTimes(2);
  expect(waiting()).toBe(1);
});

it('keeps mails over a restart, and finishes the one in hand first', async () => {
  let taken: () => void = () => undefined;
  sendMail.mockImplementationOnce(() => new Promise((resolve) => (taken = resolve)));
  queue.add('lan', mail);
  queue.add('lan', { ...mail, subject: 'Second' });
  await pass(0);
  const stopped = queue.stop();
  taken();
  await stopped;
  expect(sendMail).toHaveBeenCalledTimes(1);
  expect(waiting()).toBe(1);

  queue = newQueue();
  queue.start();
  await pass(0);
  expect(sendMail).toHaveBeenLastCalledWith({ ...mail, subject: 'Second' });
  expect(waiting()).toBe(0);
});

it('forgets the mails of a deleted account, and keeps none that cannot be sent', () => {
  queue.add('lan', mail);
  db.exec('DELETE FROM users');
  expect(waiting()).toBe(0);

  const mute = new MailQueue(
    new MailRepository(createQueries(db)),
    undefined,
    createLogger('silent'),
  );
  mute.add('lan', mail);
  expect(waiting()).toBe(0);
});
