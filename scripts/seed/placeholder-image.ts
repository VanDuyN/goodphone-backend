import { crc32, deflateSync } from 'node:zlib';

/**
 * Draws a simple phone, seen from the back, as a PNG. The sample catalogue uses
 * these instead of product photos, so the repository holds nobody else's work.
 */

const WIDTH = 480;
const HEIGHT = 640;

type Color = readonly [number, number, number];

function hsl(hue: number, saturation: number, lightness: number): Color {
  const channel = (n: number) => {
    const k = (n + hue / 30) % 12;
    const a = saturation * Math.min(lightness, 1 - lightness);
    return 255 * (lightness - a * Math.max(-1, Math.min(k - 3, 9 - k, 1)));
  };
  return [channel(0), channel(8), channel(4)];
}

const mix = (from: Color, to: Color, amount: number): Color => [
  from[0] + (to[0] - from[0]) * amount,
  from[1] + (to[1] - from[1]) * amount,
  from[2] + (to[2] - from[2]) * amount,
];

/** How much of the pixel a rounded box covers, 0 to 1, with a soft edge. */
function roundedBox(
  x: number,
  y: number,
  box: { x: number; y: number; w: number; h: number; r: number },
) {
  const dx = Math.abs(x - box.x) - box.w / 2 + box.r;
  const dy = Math.abs(y - box.y) - box.h / 2 + box.r;
  const outside = Math.hypot(Math.max(dx, 0), Math.max(dy, 0));
  const distance = outside + Math.min(Math.max(dx, dy), 0) - box.r;
  return Math.min(Math.max(0.5 - distance, 0), 1);
}

const circle = (x: number, y: number, cx: number, cy: number, radius: number) =>
  roundedBox(x, y, { x: cx, y: cy, w: radius * 2, h: radius * 2, r: radius });

function chunk(type: string, data: Buffer): Buffer {
  const body = Buffer.concat([Buffer.from(type, 'latin1'), data]);
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  const checksum = Buffer.alloc(4);
  checksum.writeUInt32BE(crc32(body));
  return Buffer.concat([length, body, checksum]);
}

function encodePng(pixels: Buffer): Buffer {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(WIDTH, 0);
  header.writeUInt32BE(HEIGHT, 4);
  header.set([8, 2, 0, 0, 0], 8); // 8 bits per channel, RGB
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(pixels, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

/** `hue` (0 to 360) colours the phone, `lenses` (1 to 3) sets its cameras. */
export function drawPhone(hue: number, lenses: number): Buffer {
  const background = hsl(hue, 0.25, 0.95);
  const shadow = hsl(hue, 0.25, 0.84);
  const bodyTop = hsl(hue, 0.42, 0.62);
  const bodyBottom = hsl(hue, 0.48, 0.4);
  const island = hsl(hue, 0.4, 0.33);
  const lens = hsl(hue, 0.25, 0.1);
  const glint = hsl(hue, 0.3, 0.7);

  const rowLength = 1 + WIDTH * 3;
  const pixels = Buffer.alloc(rowLength * HEIGHT);
  for (let y = 0; y < HEIGHT; y++) {
    for (let x = 0; x < WIDTH; x++) {
      let color = mix(
        background,
        shadow,
        roundedBox(x, y, { x: 252, y: 334, w: 256, h: 516, r: 44 }),
      );
      const body = mix(bodyTop, bodyBottom, Math.min(Math.max((y - 62) / 516, 0), 1));
      color = mix(color, body, roundedBox(x, y, { x: 240, y: 320, w: 256, h: 516, r: 44 }));
      const islandHeight = 28 + lenses * 60;
      color = mix(
        color,
        island,
        roundedBox(x, y, { x: 176, y: 86 + islandHeight / 2, w: 84, h: islandHeight, r: 30 }),
      );
      for (let i = 0; i < lenses; i++) {
        const cy = 130 + i * 60;
        color = mix(color, lens, circle(x, y, 176, cy, 24));
        color = mix(color, glint, circle(x, y, 168, cy - 8, 5));
      }
      pixels.set(color.map(Math.round), y * rowLength + 1 + x * 3);
    }
  }
  return encodePng(pixels);
}
