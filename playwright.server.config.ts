import { defineConfig, devices } from "@playwright/test";
export default defineConfig({
  testDir: "./tests/server-browser",
  timeout: 60000,
  expect: { timeout: 10000 },
  workers: 1,
  reporter: [["list"]],
  use: {
    baseURL: "http://127.0.0.1:5176",
    trace: "retain-on-failure",
    launchOptions: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH
      ? {
          executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH,
          args: ["--no-sandbox", "--disable-dev-shm-usage"],
        }
      : {},
  },
  webServer: {
    command: "node scripts/browser-test-server.mjs",
    url: "http://127.0.0.1:5176/api/health",
    reuseExistingServer: false,
  },
  projects: [
    { name: "server-desktop", use: { ...devices["Desktop Chrome"] } },
    { name: "server-mobile", use: { ...devices["Pixel 7"] } },
  ],
});
