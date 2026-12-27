import { defineConfig } from '@playwright/test';

// Browser smoke tests: every tool, run against the production build (`pnpm build` first).
// Chrome is the installed one (also on GitHub's runners); WebKit, Safari's engine, is Playwright's own build
// (`pnpm exec playwright install webkit` once).
const PORT = 4329;
// Lets context.route see requests made by service workers (helpers.ts blocks other hosts there too).
process.env.PW_EXPERIMENTAL_SERVICE_WORKER_NETWORK_EVENTS = '1';

export default defineConfig({
  testDir: 'e2e',
  timeout: 90_000,
  expect: { timeout: 30_000 },
  fullyParallel: true,
  workers: process.env.CI ? 2 : 4,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL: `http://127.0.0.1:${PORT}`,
    acceptDownloads: true,
    trace: 'retain-on-failure',
    // A service worker would fetch outside the tests' request blocking and cache across tests;
    // only the offline tests (pwa.spec.ts) turn it on.
    serviceWorkers: 'block',
  },
  projects: [
    { name: 'chrome', use: { channel: 'chrome' } },
    // Under load WebKit now and then crashes in its own WASM compiler (CalleeGroup::tryReserveCalleeForInstall)
    // while the AI models start; a second try passes and is reported as flaky.
    { name: 'webkit', use: { browserName: 'webkit' }, retries: 2 },
  ],
  webServer: {
    // Cross-origin isolated like production (vercel.json); basic.spec.ts checks the two match.
    command: `node e2e/serve.mjs ${PORT}`,
    env: { COEP: 'require-corp' },
    url: `http://127.0.0.1:${PORT}/`,
    reuseExistingServer: !process.env.CI,
    timeout: 60_000,
  },
});
