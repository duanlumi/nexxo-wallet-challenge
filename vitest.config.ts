// nexxo-fp: 588aeb69
// Tests run against a fresh PostgreSQL database per run (api/test/global-setup.ts).
import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['api/**/*.test.ts', 'web/**/*.test.ts'],
    environment: 'node',
    globalSetup: ['api/test/global-setup.ts'],
    testTimeout: 15_000,
  },
});
