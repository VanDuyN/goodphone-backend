import { spawn, type ChildProcess } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { existsSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { createServer, type AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { PASSWORD } from './support/factories.js';

// The other tests build the app themselves. These start what an operator starts, in a folder
// without an `.env`.

const EMAIL = 'owner@example.com';

let folder: string;
let env: NodeJS.ProcessEnv;
let running: ChildProcess[];

async function freePort(): Promise<number> {
  const probe = createServer().listen(0);
  await once(probe, 'listening');
  const { port } = probe.address() as AddressInfo;
  probe.close();
  await once(probe, 'close');
  return port;
}

beforeEach(async () => {
  folder = mkdtempSync(join(tmpdir(), 'goodphone-'));
  running = [];
  env = {
    PATH: process.env.PATH,
    PORT: String(await freePort()),
    JWT_SECRET: randomBytes(32).toString('hex'),
    DATABASE_PATH: join(folder, 'shop.db'),
    UPLOAD_DIR: join(folder, 'uploads'),
  };
});

afterEach(() => {
  for (const child of running) child.kill('SIGKILL');
  rmSync(folder, { recursive: true, force: true });
});

function start(script: string, extra: NodeJS.ProcessEnv = {}, args: string[] = []) {
  const child = spawn(
    process.execPath,
    ['--import', import.meta.resolve('tsx'), resolve('src', script), ...args],
    { cwd: folder, env: { ...env, ...extra }, stdio: ['ignore', 'pipe', 'pipe'] },
  );
  running.push(child);
  let output = '';
  const collect = (chunk: Buffer) => (output += chunk.toString());
  child.stdout.on('data', collect);
  child.stderr.on('data', collect);
  const closed = once(child, 'close');
  return {
    child,
    /** What it printed, once it is over. */
    finish: async () => {
      const [code] = (await closed) as [number | null];
      return { code, output };
    },
    /** Resolves when it has printed `text`; fails when it ends without. */
    prints: (text: string) =>
      new Promise<void>((done, fail) => {
        const look = () => {
          if (output.includes(text)) done();
        };
        child.stdout.on('data', look);
        child.on('close', () => {
          fail(new Error(`Ended without "${text}":\n${output}`));
        });
        look();
      }),
  };
}

describe('the server as a process', () => {
  it('serves the admin made by the command, and stops when told', async () => {
    const admin = { ADMIN_EMAIL: EMAIL, ADMIN_PASSWORD: PASSWORD, ADMIN_PHONE: '0900000001' };
    expect(await start('create-admin.ts', admin).finish()).toMatchObject({ code: 0 });
    const again = await start('create-admin.ts', admin).finish();
    expect(again.code).toBe(1);
    expect(again.output).toContain('already registered');

    const server = start('server.ts');
    await server.prints('listening');
    const url = `http://127.0.0.1:${env.PORT ?? ''}/api/v1`;
    const login = await fetch(`${url}/auth/login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: EMAIL, password: PASSWORD }),
    });
    expect(login.status).toBe(200);
    const { user, accessToken } = (await login.json()) as {
      user: { role: string };
      accessToken: string;
    };
    expect(user).toMatchObject({ role: 'admin' });

    // An open chat must not hold it up: after eight seconds it would be cut off.
    const chat = await fetch(`${url}/admin/chats/events`, {
      headers: { authorization: `Bearer ${accessToken}` },
    });
    expect(chat.status).toBe(200);
    const told = Date.now();
    server.child.kill('SIGTERM');
    expect(await chat.text()).toContain('connected');
    const stopped = await server.finish();
    expect(Date.now() - told).toBeLessThan(5000);
    expect(stopped.code).toBe(0);
    expect(stopped.output).toContain('stopped');
    expect(stopped.output).not.toContain(PASSWORD);
    // SQLite removes its log file when the last connection is closed properly.
    expect(existsSync(join(folder, 'shop.db-wal'))).toBe(false);
  });

  it('does not start with a wrong setting, and does not print its value', async () => {
    const { code, output } = await start('server.ts', { JWT_SECRET: 'too-short' }).finish();
    expect(code).not.toBe(0);
    expect(output).toContain('JWT_SECRET');
    expect(output).not.toContain('too-short');
  });

  it('ends with an error when the port is taken', async () => {
    const other = createServer().listen(Number(env.PORT));
    await once(other, 'listening');
    const { code, output } = await start('server.ts').finish();
    other.close();
    expect(code).not.toBe(0);
    expect(output).toContain('EADDRINUSE');
  });
});

describe('the maintenance commands', () => {
  it('save a backup and look for photos that nothing uses', async () => {
    const saved = await start('backup.ts', {}, [join(folder, 'backups')]).finish();
    expect(saved).toMatchObject({ code: 0 });
    expect(readdirSync(join(folder, 'backups'))).toHaveLength(1);
    expect(await start('clean-uploads.ts').finish()).toMatchObject({ code: 0 });
  });
});
