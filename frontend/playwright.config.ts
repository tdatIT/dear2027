import { defineConfig } from '@playwright/test'

// The whole app on this computer: Postgres (yours, empty), the Go API, the Worker, and stand-ins for Google and Resend. See README.md.
const database = process.env.TEST_DATABASE_URL
if (!database) throw new Error('TEST_DATABASE_URL is not set, see frontend/README.md')

const site = 'http://localhost:8787'
export default defineConfig({
  testDir: 'e2e',
  testMatch: '*.e2e.ts',
  workers: 1, // one address, so the API's rate limits are shared
  timeout: 30_000,
  expect: { timeout: 6_000 },
  use: {
    baseURL: `${site}/dear2027/`,
    actionTimeout: 8_000,
    channel: 'chrome',
    // Playwright switches the back/forward cache off, but people's browsers have it.
    launchOptions: { ignoreDefaultArgs: ['--disable-back-forward-cache'] },
  },
  webServer: [
    { command: 'node e2e/google.mjs 8790', url: 'http://localhost:8790/keys' },
    { command: 'node e2e/resend.mjs 8791', url: 'http://localhost:8791/emails' },
    {
      command: 'go run ./cmd/dear2027', cwd: '../backend', url: 'http://localhost:18080/healthz', timeout: 120_000,
      env: {
        ADDR: ':18080', DATABASE_URL: database, PUBLIC_ORIGIN: site,
        GOOGLE_ISSUER: 'http://localhost:8790', GOOGLE_CLIENT_ID: 'e2e', GOOGLE_CLIENT_SECRET: 'e2e',
        RESEND_URL: 'http://localhost:8791', RESEND_API_KEY: 'e2e',
      },
    },
    { command: 'npx wrangler dev --port 8787 --host localhost:8787 --var API_ORIGIN:http://localhost:18080', url: `${site}/dear2027/`, timeout: 60_000 },
  ],
})
