import { once } from 'node:events';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { HEARTBEAT_MS } from '../../../src/middleware/event-stream.js';
import type { ChatMessage } from '../../../src/modules/chat/schemas.js';
import { API, createTestApp, type TestContext } from '../../support/app.js';
import { signIn, type TestSession } from '../../support/factories.js';

// Supertest waits for the end of an answer, so these talk to a server that really listens.

let ctx: TestContext;
let server: Server;
let admin: TestSession;
let customer: TestSession;
let opened: AbortController[];
let sent: number;

beforeEach(async () => {
  ctx = createTestApp();
  server = ctx.app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  admin = await signIn(ctx, 'admin');
  customer = await signIn(ctx);
  opened = [];
  sent = 0;
});

afterEach(() => {
  vi.useRealTimers();
  for (const connection of opened) connection.abort();
  server.closeAllConnections();
  server.close();
});

interface Stream {
  response: Response;
  /** The next message, or undefined when the server ended the stream. */
  next: () => Promise<ChatMessage | undefined>;
  /** Everything that came, comments included. */
  raw: () => string;
  abort: () => void;
}

async function open(path: string, who: TestSession): Promise<Stream> {
  const connection = new AbortController();
  opened.push(connection);
  const { port } = server.address() as AddressInfo;
  const response = await fetch(`http://127.0.0.1:${port}${API}${path}`, {
    headers: who.auth,
    signal: connection.signal,
  });
  const reader = response.body?.pipeThrough(new TextDecoderStream()).getReader();
  let raw = '';
  let waiting = '';
  const next = async (): Promise<ChatMessage | undefined> => {
    for (;;) {
      const end = waiting.indexOf('\n\n');
      if (end >= 0) {
        const block = waiting.slice(0, end);
        waiting = waiting.slice(end + 2);
        const lines = Object.fromEntries(
          block.split('\n').map((line) => [line.split(': ')[0], line.replace(/^\w*: /, '')]),
        );
        if (lines.event !== 'message') continue;
        const message = JSON.parse(lines.data ?? '') as ChatMessage;
        expect(lines.id).toBe(String(message.id));
        return message;
      }
      const part = await reader?.read();
      if (!part || part.done) return undefined;
      raw += part.value;
      waiting += part.value;
    }
  };
  return {
    response,
    next,
    raw: () => raw,
    abort: () => {
      connection.abort();
    },
  };
}

const listen = (who = customer) => open('/me/chat/events', who);
const listenToAll = (who = admin) => open('/admin/chats/events', who);
const write = async (text: string, who = customer) => {
  const res = await request(ctx.app)
    .post(`${API}/me/chat/messages`)
    .set(who.auth)
    .send({ text, clientId: `message-${++sent}` });
  return res.body as ChatMessage;
};
const reply = async (text: string, to = customer) => {
  const res = await request(ctx.app)
    .post(`${API}/admin/chats/${to.id}/messages`)
    .set(admin.auth)
    .send({ text, clientId: `message-${++sent}` });
  return res.body as ChatMessage;
};

describe('the event stream', () => {
  it('opens at once and is kept by nobody on the way', async () => {
    const { response } = await listen();
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toContain('text/event-stream');
    expect(response.headers.get('cache-control')).toBe('no-store, no-transform');
    expect(response.headers.get('content-encoding')).toBeNull();
  });

  it('brings both sides of the conversation', async () => {
    const [mine, staff] = [await listen(), await listenToAll()];
    const question = await write('Chào shop\nCòn máy không? 📱');
    const answer = await reply('Yes');
    for (const stream of [mine, staff]) {
      expect(await stream.next()).toEqual(question);
      expect(await stream.next()).toEqual(answer);
    }
  });

  it('brings a customer nothing of the others', async () => {
    const other = await signIn(ctx);
    const [mine, staff] = [await listen(), await listenToAll()];
    const theirs = await write('Private', other);
    await reply('Private too', other);
    const own = await write('Mine');
    expect(await mine.next()).toEqual(own);
    expect(mine.raw()).not.toContain('Private');
    expect(await staff.next()).toEqual(theirs);
  });

  it('brings a repeated message once', async () => {
    const stream = await listen();
    const again = () =>
      request(ctx.app)
        .post(`${API}/me/chat/messages`)
        .set(customer.auth)
        .send({ text: 'Hello', clientId: 'same-message' });
    await again();
    await again();
    const next = await write('Next');
    expect(await stream.next()).toMatchObject({ text: 'Hello' });
    expect(await stream.next()).toEqual(next);
  });

  it('leaves what was missed to the list of messages', async () => {
    const first = await listen();
    const known = await write('Before');
    expect(await first.next()).toEqual(known);
    first.abort();
    const missed = await reply('While away');

    const second = await listen();
    const res = await request(ctx.app)
      .get(`${API}/me/chat/messages?after=${known.id}`)
      .set(customer.auth);
    expect(res.body).toEqual({ items: [missed], hasMore: false });
    const later = await reply('Back again');
    expect(await second.next()).toEqual(later);
  });

  it('ends without the message when the customer was blocked', async () => {
    const stream = await listen();
    await request(ctx.app).post(`${API}/admin/customers/${customer.id}/block`).set(admin.auth);
    await reply('Not for you any more');
    expect(await stream.next()).toBeUndefined();
    expect(stream.raw()).not.toContain('Not for you');
    expect((await listen()).response.status).toBe(401);
  });

  it('closes the oldest one of an account that opens too many', async () => {
    const other = await signIn(ctx);
    const theirs = await listen(other);
    const streams = [];
    for (let i = 0; i < 6; i++) streams.push(await listen());
    expect(await streams[0]?.next()).toBeUndefined();
    const message = await write('Hello');
    for (const stream of streams.slice(1)) expect(await stream.next()).toEqual(message);
    const own = await write('Still here', other);
    expect(await theirs.next()).toEqual(own);
  });

  it('may not be opened again and again', async () => {
    for (let i = 0; i < 30; i++) (await listen()).abort();
    expect((await listen()).response.status).toBe(429);
  });

  it('ends, and does not start again, when the server stops', async () => {
    const [mine, staff] = [await listen(), await listenToAll()];
    ctx.services.chat.close();
    expect(await mine.next()).toBeUndefined();
    expect(await staff.next()).toBeUndefined();
    expect(await (await listen()).next()).toBeUndefined();
  });

  it('shows a sign of life while nobody writes, until the token expires', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'Date'] });
    const stream = await listen();
    vi.advanceTimersByTime(HEARTBEAT_MS);
    const message = await write('Hello');
    expect(await stream.next()).toEqual(message);
    expect(stream.raw()).toContain(': ping\n\n');

    vi.advanceTimersByTime(ctx.config.accessTokenTtlSeconds * 1000);
    expect(await stream.next()).toBeUndefined();
  });
});
