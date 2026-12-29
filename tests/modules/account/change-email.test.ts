import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../../../src/app.js';
import { createContainer } from '../../../src/container.js';
import type { SendMail } from '../../../src/lib/mailer.js';
import { API, createTestApp, type TestContext } from '../../support/app.js';
import { PASSWORD, signIn, type TestSession } from '../../support/factories.js';

const NEW = 'corrected@example.com';

let ctx: TestContext;
let customer: TestSession;

const post = (path: string, body: object, auth = customer.auth) =>
  request(ctx.app)
    .post(API + path)
    .set(auth)
    .send(body);
const ask = (email = NEW, password = PASSWORD) => post('/me/email', { email, password });
const confirm = (code: string) => post('/me/email/confirm', { code });
const lastCode = () => /\b\d{8}\b/.exec(ctx.mails.at(-1)?.text ?? '')?.[0] ?? '';
const wrong = (code: string) => (code === '00000000' ? '00000001' : '00000000');
const login = (email: string) => post('/auth/login', { email, password: PASSWORD });
const emailNow = async () =>
  (await request(ctx.app).get(`${API}/me`).set(customer.auth)).body.email as string;
const rebuild = (sendMail: SendMail | undefined, env: 'test' | 'production') => {
  const config = { ...ctx.config, env };
  const services = createContainer({ config, db: ctx.db, logger: ctx.logger, sendMail });
  ctx.app = createApp({ config, db: ctx.db, services, logger: ctx.logger });
};

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  ctx = createTestApp();
  customer = await signIn(ctx);
});
afterEach(() => {
  vi.useRealTimers();
});

describe('changing the email address', () => {
  it('takes the code from the new mailbox and tells the old one', async () => {
    expect((await ask(' Corrected@Example.com ')).status).toBe(204);
    expect(ctx.mails.map(({ to }) => to)).toEqual([NEW]);
    expect(await emailNow()).toBe(customer.email);

    const res = await confirm(lastCode());
    expect([res.status, res.body.email]).toEqual([200, NEW]);
    expect(await emailNow()).toBe(NEW);
    expect((await login(NEW)).status).toBe(200);
    expect((await login(customer.email)).status).toBe(401);
    await vi.waitFor(() => {
      expect(ctx.mails.at(-1)?.to).toBe(customer.email);
    });
    expect(ctx.mails).toHaveLength(2);
  });

  it('needs the password', async () => {
    const res = await ask(NEW, 'not-the-password');
    expect([res.status, res.body.error.code]).toEqual([401, 'INVALID_CREDENTIALS']);
    expect(ctx.mails).toHaveLength(0);
  });

  it('refuses an address that has an account, also when it got one in the meantime', async () => {
    const other = await signIn(ctx);
    expect((await ask(other.email)).body.error.code).toBe('EMAIL_TAKEN');

    await ask();
    const code = lastCode();
    ctx.db.prepare('UPDATE users SET email = ? WHERE email = ?').run(NEW, other.email);
    const res = await confirm(code);
    expect([res.status, res.body.error.code]).toEqual([409, 'EMAIL_TAKEN']);
    expect(await emailNow()).toBe(customer.email);
    expect(ctx.mails).toHaveLength(1);
  });

  it('gives up on a code after five wrong tries, and after 15 minutes', async () => {
    await ask();
    const code = lastCode();
    for (let i = 0; i < 5; i++) {
      expect((await confirm(wrong(code))).body.error.code).toBe('INVALID_EMAIL_CODE');
    }
    expect((await confirm(code)).status).toBe(400);

    vi.setSystemTime(Date.now() + 60_000);
    await ask();
    vi.setSystemTime(Date.now() + 14 * 60_000 + 60_000);
    expect((await confirm(lastCode())).status).toBe(400);
  });

  it('says so when a second code is asked for too soon', async () => {
    await ask();
    const res = await ask('another@example.com');
    expect([res.status, res.body.error.code]).toEqual([429, 'TOO_MANY_REQUESTS']);
    expect(ctx.mails).toHaveLength(1);
  });

  it('does not take the code of somebody else', async () => {
    await ask();
    const other = await signIn(ctx);
    expect((await post('/me/email/confirm', { code: lastCode() }, other.auth)).status).toBe(400);
  });

  it('leaves a password code that went to the old address useless', async () => {
    await post('/auth/password-reset/request', { email: customer.email });
    const resetCode = lastCode();
    await ask();
    expect((await confirm(lastCode())).status).toBe(200);
    const body = { email: NEW, code: resetCode, newPassword: 'taken-over-now' };
    const res = await post('/auth/password-reset/confirm', body);
    expect([res.status, res.body.error.code]).toEqual([400, 'INVALID_RESET_CODE']);
  });

  it('can be tried again at once when the mail server fails', async () => {
    rebuild(() => Promise.reject(new Error('mail server down')), 'test');
    for (let i = 0; i < 2; i++) {
      const res = await ask();
      expect([res.status, res.body.error.code]).toEqual([503, 'MAIL_UNAVAILABLE']);
    }
  });

  it('is refused by a production server without mail settings', async () => {
    rebuild(undefined, 'production');
    expect((await ask()).body.error.code).toBe('MAIL_UNAVAILABLE');
  });
});
