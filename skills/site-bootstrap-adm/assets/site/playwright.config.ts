import { defineConfig, devices } from '@playwright/test';

const port = 4331;

// Needs a build made with PUBLIC_RECAPTCHA_SITE_KEY set.
export default defineConfig({
  testDir: 'tests/browser',
  workers: 1,
  timeout: 60_000,
  use: { baseURL: `http://127.0.0.1:${port}` },
  projects: [
    { name: 'desktop', use: devices['Desktop Chrome'] },
    { name: 'phone', use: devices['Pixel 7'] },
  ],
  webServer: {
    command: 'node tests/browser/serve.ts',
    env: { PORT: String(port) },
    url: `http://127.0.0.1:${port}/healthz`,
    gracefulShutdown: { signal: 'SIGTERM', timeout: 5000 },
  },
});
