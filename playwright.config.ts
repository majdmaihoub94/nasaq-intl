import { defineConfig, devices } from "@playwright/test";

const port = 3210;

/** Runs the production build against real PostgreSQL, Redis and a worker. Only Supabase Auth, Tavily, Firecrawl and Claude are local stand-ins. */
export default defineConfig({
  testDir: "tests/e2e", fullyParallel: false, workers: 1, retries: 0, timeout: 60_000, expect: { timeout: 15_000 },
  reporter: [["list"]],
  use: { baseURL: `http://localhost:${port}`, actionTimeout: 10_000, trace: "retain-on-failure" },
  projects: [{ name: "chromium", use: {
    ...devices["Desktop Chrome"],
    // E2E_BROWSER_CHANNEL=chrome uses an installed Chrome, with its own clean profile, instead of Playwright's download.
    ...(process.env.E2E_BROWSER_CHANNEL ? { channel: process.env.E2E_BROWSER_CHANNEL } : {}),
    viewport: { width: 1280, height: 800 } } }],
  webServer: { command: "tsx tests/e2e/server.ts", url: `http://localhost:${port}/api/health`, env: { E2E_PORT: String(port) }, timeout: 120_000, reuseExistingServer: false, stdout: "ignore", stderr: "pipe", gracefulShutdown: { signal: "SIGTERM", timeout: 15_000 } },
});
