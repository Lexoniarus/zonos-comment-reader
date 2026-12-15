import { defineConfig } from '@playwright/test';
export default defineConfig({
  testDir: './tests/integration',
  timeout: 900_000,
  workers: 1,
  reporter: [['list']],
});
