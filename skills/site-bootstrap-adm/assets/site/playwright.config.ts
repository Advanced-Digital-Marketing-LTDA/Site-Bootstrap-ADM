import { defineConfig, devices } from '@playwright/test';

// Each screen has its own site and email server, so both can be tested at once.
const screens = [
  { name: 'desktop', device: devices['Desktop Chrome'], port: 4331 },
  { name: 'phone', device: devices['Pixel 7'], port: 4333 },
];
const address = (port: number) => `http://127.0.0.1:${port}`;

// Needs a build made with PUBLIC_RECAPTCHA_SITE_KEY set.
export default defineConfig({
  testDir: 'tests/browser',
  timeout: 300_000,
  workers: screens.length,
  projects: screens.map(({ name, device, port }) => ({ name, workers: 1, use: { ...device, baseURL: address(port) } })),
  webServer: screens.map(({ port }) => ({
    command: 'node tests/browser/serve.ts',
    env: { PORT: String(port) },
    url: `${address(port)}/healthz`,
    gracefulShutdown: { signal: 'SIGTERM', timeout: 5000 },
  })),
});
