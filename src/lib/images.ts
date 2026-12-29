import { randomUUID } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { readdir, rm, stat, writeFile } from 'node:fs/promises';
import { basename, join } from 'node:path';
import { badRequest } from './errors.js';

const URL_PREFIX = '/uploads/';

/** The names that `save` gives. Other files in the folder are not ours to touch. */
const OWN_NAME = /^[\da-f]{8}(-[\da-f]{4}){3}-[\da-f]{12}\.(jpg|png|webp)$/;

export interface StoredImage {
  url: string;
  bytes: number;
  savedAt: Date;
}

/** Reads the type from the first bytes; the client's file name and MIME type are not trusted. */
export function detectImageExtension(data: Buffer): 'jpg' | 'png' | 'webp' | undefined {
  if (data.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff]))) return 'jpg';
  if (data.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) {
    return 'png';
  }
  if (data.toString('latin1', 0, 4) === 'RIFF' && data.toString('latin1', 8, 12) === 'WEBP') {
    return 'webp';
  }
  return undefined;
}

export class ImageStore {
  constructor(private readonly directory: string) {
    mkdirSync(directory, { recursive: true });
  }

  /** Stores the image under a new random name and returns its URL path. */
  async save(data: Buffer): Promise<string> {
    const extension = detectImageExtension(data);
    if (!extension)
      throw badRequest('INVALID_UPLOAD', 'The image must be a JPEG, PNG or WebP file');
    const name = `${randomUUID()}.${extension}`;
    await writeFile(join(this.directory, name), data, { flag: 'wx' });
    return URL_PREFIX + name;
  }

  async list(): Promise<StoredImage[]> {
    const names = (await readdir(this.directory)).filter((name) => OWN_NAME.test(name));
    return Promise.all(
      names.map(async (name) => {
        const { size, mtime } = await stat(join(this.directory, name));
        return { url: URL_PREFIX + name, bytes: size, savedAt: mtime };
      }),
    );
  }

  async remove(url: string): Promise<void> {
    await rm(join(this.directory, basename(url)), { force: true });
  }
}
