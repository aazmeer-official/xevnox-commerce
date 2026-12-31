import { defineConfig, devices } from "@playwright/test";

// Runs against the demo stores: `pnpm demo:setup && pnpm build:examples` first, or simply `pnpm test:e2e`.
export default defineConfig({
  testDir: "tests/e2e",
  workers: 1,
  timeout: 45_000,
  expect: { timeout: 10_000 },
  forbidOnly: !!process.env.CI,
  reporter: [["list"]],
  use: { trace: "retain-on-failure", screenshot: "only-on-failure" },
  projects: [{ name: "chromium", use: devices["Desktop Chrome"] }],
  webServer: [4000, 3000, 3001, 3002].map((port, i) => ({
    command: i === 0 ? "node scripts/demo.mjs --production" : "sleep 100000",
    url: port === 4000 ? "http://localhost:4000/health" : `http://localhost:${port}`,
    reuseExistingServer: !process.env.CI,
    timeout: 60_000,
    gracefulShutdown: { signal: "SIGTERM" as const, timeout: 5_000 },
  })),
});
