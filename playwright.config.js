import { defineConfig } from '@playwright/test';

// Never reuse a developer’s running demo (4387) as evidence for a different checkout.
const port = 4391;
const pages = process.env.NO_SHEEP_PAGES_URL;
const prefix = pages ? new URL(pages).pathname.replace(/\/$/, '') : '';
const baseURL = `http://127.0.0.1:${port}${prefix}/`;

export default defineConfig({
  testDir: './tests',
  testMatch: '**/*.spec.js',
  forbidOnly: true,
  retries: 0,
  reporter: process.env.NO_SHEEP_VERIFY ? [['list'], ['./tests/required.js']] : 'list',
  use: { baseURL, trace: 'retain-on-failure' },
  webServer: {
    command: `astro preview --host 127.0.0.1 --port ${port} --ignore-lock`,
    url: baseURL,
    reuseExistingServer: false,
    env: { ASTRO_TELEMETRY_DISABLED: '1' },
  },
});
