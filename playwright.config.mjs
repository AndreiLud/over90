// Browser tests for the static site, run against `wrangler dev` on 127.0.0.1:8787.
import { defineConfig, devices } from "@playwright/test";

export default defineConfig({
  testDir: "tests/site",
  outputDir: "test-results",
  timeout: 60_000,
  workers: 2,
  reporter: [["list"]],
  use: { baseURL: "http://127.0.0.1:8787", trace: "off", reducedMotion: "reduce" },
  projects: [
    { name: "desktop", use: { ...devices["Desktop Chrome"], viewport: { width: 1440, height: 900 } } },
    { name: "phone", use: { ...devices["Pixel 7"] } },
  ],
  webServer: {
    command: "npx --no-install wrangler dev --ip 127.0.0.1 --port 8787",
    url: "http://127.0.0.1:8787/",
    reuseExistingServer: true,
    timeout: 120_000,
  },
});
