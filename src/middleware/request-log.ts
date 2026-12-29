import { randomUUID } from 'node:crypto';
import type { RequestHandler } from 'express';

export type WriteLine = (line: string) => void;

/**
 * Gives every request an id, returned as `X-Request-Id`, and writes one line when it is done.
 * The query string is left out, because it can hold names and phone numbers.
 */
export function requestLog(write: WriteLine): RequestHandler {
  return (req, res, next) => {
    const id = randomUUID();
    const start = performance.now();
    const path = req.path;
    res.locals.requestId = id;
    res.setHeader('X-Request-Id', id);
    res.on('close', () => {
      const entry = {
        time: new Date().toISOString(),
        id,
        method: req.method,
        path,
        // The client gave up before the answer was complete.
        status: res.writableFinished ? res.statusCode : 'aborted',
        ms: Math.round(performance.now() - start),
        userId: req.user?.id,
      };
      write(JSON.stringify(entry));
    });
    next();
  };
}
