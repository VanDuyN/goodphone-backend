import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['tests/**/*.test.ts'],
    setupFiles: ['tests/support/setup.ts'],
    maxWorkers: 2,
    // Generous, so that a busy machine does not turn into failing tests.
    testTimeout: 60_000,
    hookTimeout: 60_000,
  },
});
