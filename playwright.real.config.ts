import { defineConfig } from '@playwright/test';
export default defineConfig({
  testDir: './tests/integration',
  timeout: 900_000,
  workers: 1,
  outputDir: process.env.ZCR_TEST_OUTPUT || '../../test-results/zonos-comment-reader-real',
  reporter: [['list']],
});
