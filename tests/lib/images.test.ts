import sharp from 'sharp';
import { expect, it } from 'vitest';
import { detectImageExtension, prepareImage } from '../../src/lib/images.js';

it.each([
  ['jpg', 'ffd8ffe000104a464946'],
  ['png', '89504e470d0a1a0a0000'],
  ['webp', '524946460000000057454250'],
  [undefined, '474946383961'], // GIF
  [undefined, '52494646000000005741564520'], // RIFF, but a WAV sound
  [undefined, ''],
])('recognises %s by its first bytes', (extension, hex) => {
  expect(detectImageExtension(Buffer.from(hex, 'hex'))).toBe(extension);
});

const blank = (width: number, height: number) =>
  sharp({ create: { width, height, channels: 3, background: 'teal' } });

it('makes a photo upright and smaller, without the place where it was taken', async () => {
  const photo = await blank(3000, 2000)
    .withExif({ IFD0: { Make: 'Camera' }, IFD3: { GPSLatitude: '10/1 46/1 0/1' } })
    .withMetadata({ orientation: 6 })
    .jpeg()
    .toBuffer();
  expect((await sharp(photo).metadata()).exif).toBeDefined();

  const ready = await sharp(await prepareImage(photo)).metadata();
  expect(ready).toMatchObject({ format: 'webp', width: 800, height: 1200 });
  expect(ready.exif).toBeUndefined();
  expect(ready.orientation).toBeUndefined();
});

it('does not enlarge a small photo', async () => {
  const ready = await prepareImage(await blank(300, 200).png().toBuffer());
  expect(await sharp(ready).metadata()).toMatchObject({ width: 300, height: 200 });
});

it('refuses a damaged photo and one with too many pixels', async () => {
  const refusal = { status: 400, code: 'INVALID_UPLOAD' };
  const damaged = Buffer.from('89504e470d0a1a0a0000', 'hex');
  await expect(prepareImage(damaged)).rejects.toMatchObject(refusal);
  const huge = await blank(9000, 6000).png().toBuffer();
  expect(huge.length).toBeLessThan(1_000_000);
  await expect(prepareImage(huge)).rejects.toMatchObject(refusal);
});
