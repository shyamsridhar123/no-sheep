import { defineConfig } from '@playwright/test';

// Keep the verification server independent of an open developer preview on 4387.
const port = 4391;
const baseURL = `http://127.0.0.1:${port}`;

export default defineConfig({
  testDir: './tests',
  testMatch: '**/*.spec.js',
  forbidOnly: true,
  retries: 0,
  reporter: process.env.NO_SHEEP_VERIFY ? [['list'], ['./tests/required.js']] : 'list',
  use: { baseURL, trace: 'retain-on-failure' },
  webServer: {
    command: `astro preview --ignore-lock --host 127.0.0.1 --port ${port}`,
    url: baseURL,
    reuseExistingServer: false,
    env: { ASTRO_TELEMETRY_DISABLED: '1' },
  },
});
