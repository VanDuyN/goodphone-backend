import { randomUUID } from 'node:crypto';
import { existsSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { cleanUploads } from '../../src/cli/clean-uploads.js';
import { API, createTestApp, type TestContext } from '../support/app.js';
import { addPhoto, addProduct, placeOrder, PNG, signIn } from '../support/factories.js';

let ctx: TestContext;
let directory: string;
const lastWeek = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);

beforeAll(() => {
  directory = mkdtempSync(join(tmpdir(), 'goodphone-clean-'));
  ctx = createTestApp({ UPLOAD_DIR: directory });
});
afterAll(() => {
  rmSync(directory, { recursive: true });
});

const age = (name: string) => {
  utimesSync(join(directory, name), lastWeek, lastWeek);
};
const place = (name: string) => {
  writeFileSync(join(directory, name), PNG);
  return name;
};
const clean = (...args: string[]) => cleanUploads(ctx.services.products, args);

describe('clean-uploads', () => {
  it('only touches old photos that neither a product nor an order shows', async () => {
    const admin = await signIn(ctx, 'admin');
    const upload = async (id: string) => {
      const name = basename(await addPhoto(ctx, admin, id));
      age(name);
      return name;
    };
    const product = await addProduct(ctx, admin);
    const shown = await upload(product);
    const { body } = await request(ctx.app)
      .post(`${API}/admin/products/${product}/photos`)
      .set(admin.auth)
      .attach('image', PNG, 'side.png');
    const gallery = basename(String(body.photos[0].url));
    age(gallery);
    const sold = await addProduct(ctx, admin);
    const bought = await upload(sold);
    await placeOrder(ctx, { items: [{ productId: sold, quantity: 1 }] });
    await upload(sold);

    const orphan = place(`${randomUUID()}.png`);
    age(orphan);
    const recent = place(`${randomUUID()}.png`);
    const foreign = place('notes.png');
    age(foreign);

    expect(await clean()).toBe(`/uploads/${orphan}\n1 unused, 1 KB. Add --delete to remove them`);
    expect(existsSync(join(directory, orphan))).toBe(true);

    expect(await clean('--delete')).toContain('1 unused, 1 KB, deleted');
    expect(existsSync(join(directory, orphan))).toBe(false);
    for (const name of [shown, gallery, bought, recent, foreign]) {
      expect(existsSync(join(directory, name)), name).toBe(true);
    }
    expect(await clean()).toBe('Every photo is in use');
  });

  it('deletes nothing when the database is not the one of the photos', async () => {
    const photo = place(`${randomUUID()}.webp`);
    age(photo);
    const wrong = createTestApp({ UPLOAD_DIR: directory });
    await expect(cleanUploads(wrong.services.products, ['--delete'])).rejects.toThrow(
      'DATABASE_PATH',
    );
    expect(existsSync(join(directory, photo))).toBe(true);
  });

  it('does not guess what a mistyped option means', async () => {
    await expect(clean('--delet')).rejects.toThrow('--delet');
  });
});
