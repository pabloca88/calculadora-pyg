import { defineConfig, devices } from '@playwright/test';

// The service worker only exists in the production build, so this runs apart
// from `npm run test:e2e`, on its own port.
export default defineConfig({
  testDir: './e2e',
  testMatch: ['offline.spec.ts'],
  workers: 1,
  reporter: 'list',
  use: { ...devices['Pixel 5'], baseURL: 'http://localhost:3100' },
  webServer: {
    command: 'npm run build && npx next start -p 3100',
    url: 'http://localhost:3100',
    reuseExistingServer: false,
    timeout: 120000,
  },
});
