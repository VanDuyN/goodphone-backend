import type { Request, RequestHandler, Response } from 'express';

/** Shorter than the 60 seconds after which proxies and the app take a silent connection for dead. */
export const HEARTBEAT_MS = 25_000;

export interface StreamEvent {
  id: number;
  name: string;
  data: unknown;
}

export interface EventStream {
  send: (event: StreamEvent) => void;
  end: () => void;
}

/**
 * Keeps the answer open and writes server-sent events to it. `subscribe` returns the function that
 * undoes it; when it throws, the client gets a normal error.
 *
 * A stream outlives the check at its start. So the guard of the route is asked again before
 * everything that is sent: an expired token or a blocked account ends the stream, and the client
 * finds out why when it connects again.
 */
export function streamEvents(
  req: Request,
  res: Response,
  guard: RequestHandler,
  subscribe: (stream: EventStream) => () => void,
): void {
  const isAllowed = () => {
    let passed = false;
    try {
      void guard(req, res, (error?: unknown) => {
        passed = error === undefined;
      });
    } catch {
      return false;
    }
    return passed;
  };
  const end = () => {
    res.end();
  };
  const write = (text: string) => {
    if (res.writableEnded) return;
    if (isAllowed()) res.write(text);
    else end();
  };

  const unsubscribe = subscribe({
    send: ({ id, name, data }) => {
      write(`event: ${name}\nid: ${id}\ndata: ${JSON.stringify(data)}\n\n`);
    },
    end,
  });
  const heartbeat = setInterval(() => {
    // Nothing was read since the last beat. Waiting longer would only collect messages in memory.
    if (res.writableNeedDrain) res.destroy();
    else write(': ping\n\n');
  }, HEARTBEAT_MS);
  res.on('close', () => {
    clearInterval(heartbeat);
    unsubscribe();
  });
  if (res.writableEnded) return;

  res.set({
    'Content-Type': 'text/event-stream; charset=utf-8',
    // `no-transform` also keeps the compression middleware from holding events back.
    'Cache-Control': 'no-store, no-transform',
    // The connection is of no use to another request, and must not delay a shutdown.
    Connection: 'close',
    'X-Accel-Buffering': 'no',
  });
  res.write(': connected\n\n');
}
