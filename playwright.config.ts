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
  webServer: {
    command: `node scripts/demo.mjs --production ${process.env.CI ? "" : "--reuse"}`,
    wait: { stdout: /Everything is running/ },
    timeout: 60_000,
    gracefulShutdown: { signal: "SIGTERM", timeout: 5_000 },
  },
});
