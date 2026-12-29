import { expect, it } from 'vitest';
import { detectImageExtension } from '../../src/lib/images.js';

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
