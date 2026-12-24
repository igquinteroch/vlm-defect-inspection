import { mkdirSync } from "node:fs";

import { devices, test } from "@playwright/test";

/** `npm run screenshots` saves every screen, on desktop and on a phone, in web/screenshots/. */

const SCREENS = {
  "1-overview": "/",
  "2-inspect": "/inspect",
  "3-review-queue": "/review",
  "4-review-board": "first pending board",
  "5-dashboard": "/dashboard",
  "6-results": "/results",
  "7-settings": "/settings",
};

const { viewport, userAgent, deviceScaleFactor, isMobile, hasTouch } = devices["Pixel 7"];
const SIZES = {
  desktop: { viewport: { width: 1440, height: 900 } },
  mobile: { viewport, userAgent, deviceScaleFactor, isMobile, hasTouch },
};

for (const [size, use] of Object.entries(SIZES)) {
  test.describe(size, () => {
    test.use(use);
    for (const [name, path] of Object.entries(SCREENS)) {
      test(name, async ({ page }) => {
        await page.goto(path.startsWith("/") ? path : "/review");
        if (!path.startsWith("/")) {
          await page.getByRole("tabpanel").getByRole("link").first().click();
          await page.getByRole("heading", { name: "Your decision" }).waitFor();
        }
        await page.getByText("Loading…").waitFor({ state: "detached" });
        // Lazy photos only load when they come into view.
        await page.evaluate(async () => {
          for (const image of document.images) image.loading = "eager";
          await Promise.all([...document.images].map((i) => i.decode().catch(() => undefined)));
        });
        mkdirSync(`screenshots/${size}`, { recursive: true });
        await page.screenshot({ path: `screenshots/${size}/${name}.png`, fullPage: true });
      });
    }
  });
}
