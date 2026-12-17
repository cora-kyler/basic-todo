import { defineConfig } from '@playwright/test'

export default defineConfig({
  testDir: 'tests',
  testMatch: '*.spec.ts',
  workers: 1,
  retries: 0,
  timeout: 18000,
  use: {
    baseURL: 'http://127.0.0.1:8790',
    channel: process.env.PW_CHANNEL || undefined,
    hasTouch: true,
  },
  webServer: {
    command: `wrangler dev --local --port 8790 --ip 127.0.0.1 --persist-to .wrangler/e2e-${process.pid} --show-interactive-dev-session=false`,
    url: 'http://127.0.0.1:8790/',
    reuseExistingServer: false,
    env: { WRANGLER_SEND_METRICS: 'false', WRANGLER_HIDE_BANNER: 'true' },
  },
})
