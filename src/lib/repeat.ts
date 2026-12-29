import type { Logger } from 'pino';

/**
 * Runs a short job now and then for as long as the server runs. A failure is logged
 * and does not stop the next run.
 */
export function repeat(name: string, everyMs: number, job: () => void, logger: Logger) {
  const run = () => {
    try {
      job();
    } catch (error) {
      logger.error({ err: error, job: name }, 'job failed, will run again later');
    }
  };
  run();
  setInterval(run, everyMs).unref();
}
