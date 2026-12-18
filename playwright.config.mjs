// Browser tests for the static site, run against `wrangler dev` on 127.0.0.1 (port 8787 unless
// OVER90_PORT says otherwise, so several test runs can each have their own server).
import { defineConfig, devices } from "@playwright/test";

const PORT = Number(process.env.OVER90_PORT || 8787);
const BASE = `http://127.0.0.1:${PORT}`;

export default defineConfig({
  testDir: "tests/site",
  outputDir: process.env.OVER90_PORT ? `test-results/port-${PORT}` : "test-results",
  timeout: 60_000,
  workers: 2,
  reporter: [["list"]],
  use: { baseURL: BASE, trace: "off", reducedMotion: "reduce" },
  projects: [
    { name: "desktop", use: { ...devices["Desktop Chrome"], viewport: { width: 1440, height: 900 } } },
    { name: "phone", use: { ...devices["Pixel 7"] } },
  ],
  webServer: {
    command: `npx --no-install wrangler dev --ip 127.0.0.1 --port ${PORT} --inspector-port ${PORT + 1000}`,
    url: `${BASE}/`,
    reuseExistingServer: true,
    timeout: 120_000,
  },
});
