import type { RequestHandler } from 'express';
import multer from 'multer';
import { badRequest } from '../lib/errors.js';

const MAX_IMAGE_BYTES = 5 * 1024 * 1024;

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_IMAGE_BYTES, files: 1, fields: 5, fieldSize: 100 * 1024 },
});

const readImage = upload.single('image');

/** Reads an optional file part named `image`; requests that are not multipart pass through. */
export const imageUpload: RequestHandler = (req, res, next) => {
  void readImage(req, res, (error: unknown) => {
    // Multer reports its limits as MulterError; anything else is a form it could not parse.
    if (error && !(error instanceof multer.MulterError)) {
      next(badRequest('INVALID_UPLOAD', 'The form data cannot be read'));
    } else {
      next(error);
    }
  });
};

/**
 * The JSON payload of a request that may be plain JSON or multipart with the
 * JSON in a text part named `data`.
 */
export function readDataPart(body: unknown, isMultipart: boolean): unknown {
  if (!isMultipart) return body;
  const data = (body as { data?: unknown } | undefined)?.data;
  if (typeof data !== 'string') {
    throw badRequest('INVALID_UPLOAD', 'Send the product as JSON in a part named "data"');
  }
  try {
    return JSON.parse(data);
  } catch {
    throw badRequest('INVALID_JSON', 'The "data" part is not valid JSON');
  }
}
