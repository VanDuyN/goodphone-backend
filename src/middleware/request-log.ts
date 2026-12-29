import { randomUUID } from 'node:crypto';
import type { Request, RequestHandler, Response } from 'express';
import type { Logger } from 'pino';
import { pinoHttp } from 'pino-http';

/**
 * Gives every request an id, returned as `X-Request-Id`, and writes one line when it is done.
 * Only what is named here is written. The query string, the headers and the body stay out, because
 * they hold names, phone numbers, passwords and tokens.
 */
export function requestLog(logger: Logger): RequestHandler {
  return pinoHttp<Request, Response>({
    logger,
    quietReqLogger: true,
    genReqId: (_req, res) => {
      const id = randomUUID();
      res.setHeader('X-Request-Id', id);
      return id;
    },
    customAttributeKeys: { reqId: 'id', responseTime: 'ms' },
    customProps: (req, res) => ({
      method: req.method,
      path: req.originalUrl.split('?')[0],
      status: res.statusCode,
      userId: req.user?.id,
    }),
    customLogLevel: (_req, res, error) => {
      if (error || res.statusCode >= 500) return 'error';
      return res.writableFinished ? 'info' : 'warn';
    },
    customSuccessMessage: (_req, res) => (res.writableFinished ? 'answered' : 'aborted by client'),
    customErrorMessage: () => 'failed',
    serializers: { req: () => undefined, res: () => undefined },
  });
}
