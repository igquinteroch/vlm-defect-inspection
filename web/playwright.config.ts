import { defineConfig, devices } from "@playwright/test";

const PORT = 3100;

/**
 * The site is built against an address where nothing listens, so every test starts in demo mode with
 * no backend. The tests of the live mode answer that address themselves: no real model is called.
 */
export const API = "http://127.0.0.1:9";

export default defineConfig({
  testDir: "./e2e",
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [["list"], ["html", { open: "never" }]] : "list",
  use: { baseURL: `http://localhost:${PORT}`, trace: "retain-on-failure" },
  projects: [
    { name: "desktop", testIgnore: /screenshots/, use: { ...devices["Desktop Chrome"] } },
    { name: "mobile", testIgnore: /screenshots/, use: { ...devices["Pixel 7"] } },
    { name: "screenshots", testMatch: /screenshots/, use: { ...devices["Desktop Chrome"] } },
  ],
  webServer: {
    command: `npm run build && npm run start -- --port ${PORT}`,
    url: `http://localhost:${PORT}`,
    env: { NEXT_PUBLIC_API_URL: API },
    reuseExistingServer: !process.env.CI,
    timeout: 180_000,
  },
});
