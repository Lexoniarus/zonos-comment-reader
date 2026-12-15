import { defineConfig } from '@playwright/test';
export default defineConfig({
  testDir: './tests/e2e',
  timeout: 45_000,
  workers: 1,
  outputDir: process.env.ZCR_TEST_OUTPUT || '../../test-results/zonos-comment-reader',
  reporter: [['list']],
  use: { trace: 'retain-on-failure' },
});
