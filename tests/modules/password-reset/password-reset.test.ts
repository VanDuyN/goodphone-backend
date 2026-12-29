import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../../../src/app.js';
import { createContainer, createMailer } from '../../../src/container.js';
import { API, createTestApp, type TestContext } from '../../support/app.js';
import { PASSWORD, signIn, type TestSession } from '../../support/factories.js';

const NEW_PASSWORD = 'a-brand-new-one';

let ctx: TestContext;
let customer: TestSession;

const post = (path: string, body: object) =>
  request(ctx.app)
    .post(API + path)
    .send(body);
const ask = (address = customer.email) => post('/auth/password-reset/request', { email: address });
const confirm = (code: string, address = customer.email) =>
  post('/auth/password-reset/confirm', { email: address, code, newPassword: NEW_PASSWORD });
const lastCode = () => /\b\d{8}\b/.exec(ctx.mails.at(-1)?.text ?? '')?.[0] ?? '';
const wrong = (code: string) => (code === '00000000' ? '00000001' : '00000000');

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  ctx = createTestApp();
  customer = await signIn(ctx);
});
afterEach(() => {
  vi.useRealTimers();
});

describe('a forgotten password', () => {
  it('is replaced with the code from the mail, which ends every sign-in', async () => {
    expect((await ask()).status).toBe(204);
    expect(ctx.mails).toHaveLength(1);
    expect(ctx.mails[0]?.to).toBe(customer.email);

    expect((await confirm(lastCode())).status).toBe(204);
    const me = await request(ctx.app).get(`${API}/me`).set(customer.auth);
    expect(me.status).toBe(401);
    expect(ctx.db.prepare('SELECT count(*) FROM refresh_tokens').pluck().get()).toBe(0);
    expect((await post('/auth/login', { email: customer.email, password: PASSWORD })).status).toBe(
      401,
    );
    expect(
      (await post('/auth/login', { email: customer.email, password: NEW_PASSWORD })).status,
    ).toBe(200);
  });

  it('does not reveal whether an address has an account', async () => {
    const known = await ask();
    const unknown = await ask('nobody@example.com');
    expect([unknown.status, unknown.text]).toEqual([known.status, known.text]);
    expect(ctx.mails).toHaveLength(1);

    const wrongCode = await confirm(wrong(lastCode()));
    const noAccount = await confirm('12345678', 'nobody@example.com');
    expect(wrongCode.status).toBe(400);
    expect(wrongCode.body.error.code).toBe('INVALID_RESET_CODE');
    expect(noAccount.body).toEqual(wrongCode.body);
  });

  it('takes a code once, even when it is sent twice at the same time', async () => {
    await ask();
    const code = lastCode();
    const answers = await Promise.all([confirm(code), confirm(code)]);
    expect(answers.map(({ status }) => status).sort()).toEqual([204, 400]);
  });

  it('gives up on a code after five wrong tries', async () => {
    await ask();
    const code = lastCode();
    for (let i = 0; i < 5; i++) await confirm(wrong(code));
    expect((await confirm(code)).status).toBe(400);
  });

  it('refuses a code after 15 minutes', async () => {
    await ask();
    vi.setSystemTime(Date.now() + 15 * 60_000);
    expect((await confirm(lastCode())).status).toBe(400);
  });

  it('sends one mail a minute, and only the newest code works', async () => {
    await ask();
    const first = lastCode();
    await ask();
    expect(ctx.mails).toHaveLength(1);

    vi.setSystemTime(Date.now() + 60_000);
    await ask();
    expect(ctx.mails).toHaveLength(2);
    if (first !== lastCode()) expect((await confirm(first)).status).toBe(400);
    expect((await confirm(lastCode())).status).toBe(204);
  });

  it('keeps no readable code in the database', async () => {
    await ask();
    const row = JSON.stringify(ctx.db.prepare('SELECT * FROM one_time_codes').all());
    expect(row).not.toContain(lastCode());
  });

  it('is refused by a production server without mail settings', async () => {
    const config = { ...ctx.config, env: 'production' as const };
    const services = createContainer({
      config,
      db: ctx.db,
      logger: ctx.logger,
      sendMail: createMailer(config, ctx.logger),
    });
    ctx.app = createApp({ config, db: ctx.db, services, logger: ctx.logger });
    const res = await ask();
    expect([res.status, res.body.error.code]).toEqual([503, 'MAIL_UNAVAILABLE']);
  });

  it('answers and writes a line in the log when the mail server fails', async () => {
    const error = vi.spyOn(ctx.logger, 'error');
    const services = createContainer({
      config: ctx.config,
      db: ctx.db,
      logger: ctx.logger,
      sendMail: () => Promise.reject(new Error('mail server is down')),
    });
    ctx.app = createApp({ config: ctx.config, db: ctx.db, services, logger: ctx.logger });
    expect((await ask()).status).toBe(204);
    expect(error).toHaveBeenCalledOnce();
  });
});
