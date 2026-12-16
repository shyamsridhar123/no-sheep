import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './tests',
  testMatch: '**/*.spec.js',
  forbidOnly: true,
  retries: 0,
  reporter: process.env.NO_SHEEP_VERIFY ? [['list'], ['./tests/required.js']] : 'list',
  use: { baseURL: 'http://127.0.0.1:4387', trace: 'retain-on-failure' },
  webServer: {
    command: 'npm run preview',
    url: 'http://127.0.0.1:4387',
    reuseExistingServer: false,
    env: { ASTRO_TELEMETRY_DISABLED: '1' },
  },
});
