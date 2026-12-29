import type { ErrorRequestHandler, RequestHandler } from 'express';
import multer from 'multer';
import { ZodError } from 'zod';
import { ApiError } from '../lib/errors.js';

export const notFoundHandler: RequestHandler = (req, _res, next) => {
  next(new ApiError(404, 'ROUTE_NOT_FOUND', `No route for ${req.method} ${req.path}`));
};

function toApiError(err: unknown): ApiError | undefined {
  if (err instanceof ApiError) return err;

  if (err instanceof ZodError) {
    const details = err.issues.map((issue) => ({
      field: issue.path.join('.'),
      message: issue.message,
    }));
    return new ApiError(400, 'VALIDATION_ERROR', 'The request is not valid', details);
  }

  if (err instanceof multer.MulterError) {
    if (err.code === 'LIMIT_FILE_SIZE') {
      return new ApiError(413, 'FILE_TOO_LARGE', 'The image is larger than 5 MB');
    }
    return new ApiError(400, 'INVALID_UPLOAD', err.message);
  }

  // Raised when a path contains a malformed percent escape such as %ZZ.
  if (err instanceof URIError) return new ApiError(400, 'INVALID_URL', 'The URL is not valid');

  // The body parser marks what the client did wrong. Mostly it gives a type, but not for a body
  // that says it is compressed and is not.
  if (err instanceof Error && 'expose' in err && err.expose === true) {
    const type = 'type' in err ? err.type : undefined;
    if (type === 'entity.parse.failed') {
      return new ApiError(400, 'INVALID_JSON', 'The request body is not valid JSON');
    }
    if (type === 'entity.too.large') {
      return new ApiError(413, 'BODY_TOO_LARGE', 'The request body is too large');
    }
    return new ApiError(400, 'INVALID_BODY', 'The request body cannot be read');
  }

  return undefined;
}

export const errorHandler: ErrorRequestHandler = (err, _req, res, next) => {
  if (res.headersSent) {
    next(err);
    return;
  }
  const known = toApiError(err);
  // The request log writes it down, next to the id of the request.
  if (!known) res.err = err instanceof Error ? err : new Error(String(err));
  const error = known ?? new ApiError(500, 'INTERNAL_ERROR', 'Something went wrong');
  res.status(error.status).json({
    error: { code: error.code, message: error.message, details: error.details ?? [] },
  });
};
