import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createLogger } from '../../src/lib/logger.js';
import { repeat } from '../../src/lib/repeat.js';

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

it('runs a job now and at every interval, also after a failure', () => {
  const logger = createLogger('silent');
  const logged = vi.spyOn(logger, 'error');
  const job = vi.fn().mockImplementationOnce(() => {
    throw new Error('database is locked');
  });

  repeat('test', 1000, job, logger);
  expect(job).toHaveBeenCalledTimes(1);
  expect(logged).toHaveBeenCalledOnce();

  vi.advanceTimersByTime(2500);
  expect(job).toHaveBeenCalledTimes(3);
  expect(logged).toHaveBeenCalledOnce();
});
