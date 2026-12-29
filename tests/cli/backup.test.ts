import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { backup } from '../../src/cli/backup.js';
import { API, createTestApp } from '../support/app.js';
import { addPhoto, addProduct, signIn } from '../support/factories.js';

let directory: string;
beforeAll(() => {
  directory = mkdtempSync(join(tmpdir(), 'goodphone-backup-'));
});
afterAll(() => {
  rmSync(directory, { recursive: true });
});

describe('backup', () => {
  it('can be used as the data of another server', async () => {
    const ctx = createTestApp({
      DATABASE_PATH: join(directory, 'live.db'),
      UPLOAD_DIR: join(directory, 'live'),
    });
    const admin = await signIn(ctx, 'admin');
    const id = await addProduct(ctx, admin);
    const photo = await addPhoto(ctx, admin, id);

    const saved = await backup(ctx.db, ctx.config.uploadDir, join(directory, 'backups'));
    expect(readdirSync(saved).sort()).toEqual(['goodphone.db', 'uploads']);
    expect(readdirSync(join(directory, 'backups'))).toHaveLength(1);
    ctx.db.close();

    const restored = createTestApp({
      DATABASE_PATH: join(saved, 'goodphone.db'),
      UPLOAD_DIR: join(saved, 'uploads'),
    });
    const product = await request(restored.app).get(`${API}/products/${id}`);
    expect(product.body.imageUrl).toBe(photo);
    expect((await request(restored.app).get(photo)).status).toBe(200);
    restored.db.close();
  });
});
