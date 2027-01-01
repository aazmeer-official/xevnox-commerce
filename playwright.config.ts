import { defineConfig, devices } from "@playwright/test";

// The dashboard sends Cross-Origin-Opener-Policy. Playwright's build of Firefox then moves to another process, and now and then loses track
// of the page while it does. The header itself stays, and is checked in security.test.ts.
const firefox = {
  ...devices["Desktop Firefox"],
  launchOptions: { firefoxUserPrefs: { "browser.tabs.remote.useCrossOriginOpenerPolicy": false } },
};
const BROWSERS = { chromium: devices["Desktop Chrome"], firefox, webkit: devices["Desktop Safari"] };
const browser = (process.env.BROWSER_NAME ?? "chromium") as keyof typeof BROWSERS;

// Runs against the demo stores: `pnpm demo:setup && pnpm build:examples` first, or simply `pnpm test:e2e`. BROWSER_NAME=firefox or webkit tries another browser.
export default defineConfig({
  testDir: "tests/e2e",
  workers: 1,
  timeout: 45_000,
  expect: { timeout: 10_000 },
  forbidOnly: !!process.env.CI,
  reporter: [["list"]],
  use: { trace: "retain-on-failure", screenshot: "only-on-failure" },
  projects: [{ name: browser, use: BROWSERS[browser] }],
  webServer: {
    command: `node scripts/demo.mjs --production ${process.env.CI ? "" : "--reuse"}`,
    wait: { stdout: /Everything is running/ },
    timeout: 60_000,
    gracefulShutdown: { signal: "SIGTERM", timeout: 5_000 },
  },
});
