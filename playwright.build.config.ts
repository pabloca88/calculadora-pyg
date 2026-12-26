import { defineConfig, devices } from '@playwright/test';

/**
 * What must pass before a production deploy: every test except the live
 * monitor, against the production build. No retries: a test that only passes
 * the second time is a failure here. Stop `npm run dev` first, both use .next.
 */
const PORT = 3100;

export default defineConfig({
  testDir: './e2e',
  tag: '@regression',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: 0,
  reporter: [['list'], ['html', { open: 'never' }]],
  use: {
    ...devices['Pixel 5'],
    baseURL: `http://localhost:${PORT}`,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [
    {
      name: 'app',
      testIgnore: ['**/live-rates.spec.ts', '**/offline.spec.ts'],
      // With the service worker on, the mocked rates could be bypassed.
      use: { serviceWorkers: 'block' },
    },
    // In order, in one worker: its last test swaps the served sw.js.
    { name: 'offline', testMatch: '**/offline.spec.ts', fullyParallel: false },
  ],
  webServer: {
    command: `node e2e/serve-build.mjs ${PORT}`,
    url: `http://localhost:${PORT}`,
    reuseExistingServer: false,
    timeout: 180000,
    stdout: 'pipe',
    // Time to put the generated files back.
    gracefulShutdown: { signal: 'SIGTERM', timeout: 5000 },
  },
});
