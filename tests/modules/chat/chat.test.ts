import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import type { Chat, ChatMessage } from '../../../src/modules/chat/schemas.js';
import { API, createTestApp, type TestContext } from '../../support/app.js';
import { PASSWORD, signIn, type TestSession } from '../../support/factories.js';

let ctx: TestContext;
let admin: TestSession;
let customer: TestSession;
let sent: number;

beforeEach(async () => {
  ctx = createTestApp();
  admin = await signIn(ctx, 'admin');
  customer = await signIn(ctx);
  sent = 0;
});

const clientId = () => `message-${++sent}`;
const write = (text: string, who = customer, id = clientId()) =>
  request(ctx.app).post(`${API}/me/chat/messages`).set(who.auth).send({ text, clientId: id });
const reply = (text: string, to = customer.id, id = clientId()) =>
  request(ctx.app)
    .post(`${API}/admin/chats/${to}/messages`)
    .set(admin.auth)
    .send({ text, clientId: id });
const mine = (query = '', who = customer) =>
  request(ctx.app).get(`${API}/me/chat/messages${query}`).set(who.auth);
const conversation = (id: string) =>
  request(ctx.app).get(`${API}/admin/chats/${id}/messages`).set(admin.auth);
const chats = async (query = '') => {
  const { body } = await request(ctx.app).get(`${API}/admin/chats${query}`).set(admin.auth);
  return (body as { items: Chat[] }).items;
};
const markRead = (upTo: unknown, id = customer.id) =>
  request(ctx.app).post(`${API}/admin/chats/${id}/read`).set(admin.auth).send({ upTo });
const texts = (body: unknown) => (body as { items: ChatMessage[] }).items.map(({ text }) => text);

describe('a conversation', () => {
  it('starts empty', async () => {
    expect((await mine()).body).toEqual({ items: [], hasMore: false });
    expect((await conversation(customer.id)).body).toEqual({ items: [], hasMore: false });
    expect(await chats()).toEqual([]);
  });

  it('is the same for the customer and the staff, oldest first', async () => {
    const question = await write('  Is the Redmi in stock?  ');
    expect(question.status).toBe(201);
    expect(question.body).toMatchObject({
      customerId: customer.id,
      sender: 'customer',
      text: 'Is the Redmi in stock?',
    });
    const answer = await reply('Yes, five of them.');
    expect(answer.status).toBe(201);
    expect(answer.body).toMatchObject({ customerId: customer.id, sender: 'staff' });

    const expected = { items: [question.body, answer.body], hasMore: false };
    expect((await mine()).body).toEqual(expected);
    expect((await conversation(customer.id)).body).toEqual(expected);
  });

  it('does not tell the customer which colleague answered', async () => {
    const { body } = await reply('Hello');
    expect(JSON.stringify(body)).not.toContain(admin.id);
  });

  it('is seen by its own customer only', async () => {
    const other = await signIn(ctx);
    await write('Mine');
    await write('Theirs', other);
    expect(texts((await mine()).body)).toEqual(['Mine']);
    expect(texts((await mine('', other)).body)).toEqual(['Theirs']);
  });

  it('is read in parts, in both directions', async () => {
    const ids: number[] = [];
    for (const text of ['1', '2', '3', '4', '5']) ids.push((await write(text)).body.id);

    const latest = (await mine('?limit=2')).body;
    expect([texts(latest), latest.hasMore]).toEqual([['4', '5'], true]);
    const older = (await mine(`?limit=2&before=${ids[3]}`)).body;
    expect([texts(older), older.hasMore]).toEqual([['2', '3'], true]);
    const oldest = (await mine(`?limit=2&before=${ids[1]}`)).body;
    expect([texts(oldest), oldest.hasMore]).toEqual([['1'], false]);

    const missed = (await mine(`?limit=2&after=${ids[1]}`)).body;
    expect([texts(missed), missed.hasMore]).toEqual([['3', '4'], true]);
    const rest = (await mine(`?limit=2&after=${ids[3]}`)).body;
    expect([texts(rest), rest.hasMore]).toEqual([['5'], false]);
    expect((await mine(`?after=${ids[4]}`)).body).toEqual({ items: [], hasMore: false });
  });

  it('is deleted with the account', async () => {
    await write('Remember me?');
    await reply('Of course.');
    const closed = await request(ctx.app)
      .post(`${API}/me/delete`)
      .set(customer.auth)
      .send({ password: PASSWORD });
    expect(closed.status).toBe(204);
    expect(await chats()).toEqual([]);
    const left = ctx.db.prepare('SELECT COUNT(*) AS n FROM chat_messages').get();
    expect(left).toEqual({ n: 0 });
  });

  it('keeps the answers of a colleague whose account is gone', async () => {
    await reply('Hello');
    ctx.db.prepare('DELETE FROM users WHERE id = ?').run(admin.id);
    expect(texts((await mine()).body)).toEqual(['Hello']);
  });
});

describe('sending', () => {
  it('the same message twice saves it once', async () => {
    const first = await write('Hello', customer, 'same-message');
    const second = await write('Hello', customer, 'same-message');
    expect(second.status).toBe(201);
    expect(second.body).toEqual(first.body);
    expect(texts((await mine()).body)).toEqual(['Hello']);
  });

  it('another text under a used clientId is refused', async () => {
    await write('Hello', customer, 'same-message');
    const res = await write('Goodbye', customer, 'same-message');
    expect([res.status, res.body.error.code]).toEqual([409, 'IDEMPOTENCY_KEY_REUSED']);
  });

  it('may use a clientId that another customer or the staff used', async () => {
    const other = await signIn(ctx);
    const answers = [
      await write('Hello', customer, 'same-message'),
      await write('Hi', other, 'same-message'),
      await reply('Welcome', customer.id, 'same-message'),
    ];
    expect(answers.map(({ status }) => status)).toEqual([201, 201, 201]);
  });

  it.each([
    ['nothing but spaces', '   '],
    ['more than 1000 characters', 'x'.repeat(1001)],
    ['no text', undefined],
  ])('%s is refused', async (_name, text) => {
    const res = await write(text as string);
    expect([res.status, res.body.error.code]).toEqual([400, 'VALIDATION_ERROR']);
  });

  it('takes 1000 characters', async () => {
    expect((await write('x'.repeat(1000))).status).toBe(201);
  });

  it('is limited per account, and not for the others', async () => {
    const other = await signIn(ctx);
    for (let i = 0; i < 20; i++) expect((await write(`${i}`)).status).toBe(201);
    const res = await write('One too many');
    expect([res.status, res.body.error.code]).toEqual([429, 'TOO_MANY_REQUESTS']);
    expect((await write('Hello', other)).status).toBe(201);
    expect((await reply('Slow down, please.')).status).toBe(201);
    expect((await mine()).status).toBe(200);
  });
});

describe('staff', () => {
  it('has no conversation of its own', async () => {
    const answers = [
      await mine('', admin),
      await write('Hello', admin),
      await request(ctx.app).get(`${API}/me/chat/events`).set(admin.auth),
    ];
    for (const { status, body } of answers) {
      expect([status, body.error.code]).toEqual([403, 'FORBIDDEN']);
    }
  });

  it('cannot open a conversation with nobody, or with a colleague', async () => {
    for (const id of ['does-not-exist', admin.id]) {
      const answers = [await conversation(id), await reply('Hello', id), await markRead(1, id)];
      expect(answers.map(({ status }) => status)).toEqual([404, 404, 404]);
    }
  });

  it('sees the conversations with the latest message first', async () => {
    const other = await signIn(ctx);
    await write('First');
    await write('Second', other);
    expect((await chats()).map(({ customer: { id } }) => id)).toEqual([other.id, customer.id]);

    const last = await write('Third');
    const [top] = await chats('?limit=1');
    expect(top).toEqual({
      customer: { id: customer.id, firstName: 'Test', lastName: 'customer', email: customer.email },
      lastMessage: last.body,
      unreadCount: 2,
    });
  });

  it('counts what customers wrote until it is marked as read', async () => {
    const first = (await write('One')).body.id as number;
    const second = (await write('Two')).body.id as number;
    await reply('An answer is not unread');
    const unread = async () => (await chats())[0]?.unreadCount;
    expect(await unread()).toBe(2);

    expect((await markRead(first)).status).toBe(204);
    expect(await unread()).toBe(1);
    await markRead(second);
    expect(await unread()).toBe(0);
    // Another colleague was behind.
    await markRead(first);
    expect(await unread()).toBe(0);
    expect(await chats('?unread=true')).toEqual([]);
    expect(await chats('?unread=false')).toHaveLength(1);
  });

  it('cannot mark messages as read that are not written yet', async () => {
    await write('One');
    await markRead(1_000_000);
    await write('Two');
    expect(await chats('?unread=true')).toMatchObject([{ unreadCount: 1 }]);
  });
});
