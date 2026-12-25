import { mkdirSync } from "node:fs";

import { devices, type Page, test } from "@playwright/test";

import { API } from "../playwright.config";
import lines from "../src/demo/product-lines.json" with { type: "json" };
import samples from "../src/demo/samples.json" with { type: "json" };

/** `npm run screenshots` saves every screen, on desktop and on a phone, in web/screenshots/. */

const SCREENS = {
  "1-try-it": "/",
  "2-operations-queue": "/operations",
  "3-operations-board": "first pending board",
  "4-operations-dashboard": "/operations/dashboard",
  "5-evaluation": "/evaluation",
  "6-admin": "/settings",
};

const { viewport, userAgent, deviceScaleFactor, isMobile, hasTouch } = devices["Pixel 7"];
const SIZES = {
  desktop: { viewport: { width: 1440, height: 900 } },
  mobile: { viewport, userAgent, deviceScaleFactor, isMobile, hasTouch },
};

/** Lazy photos only load when they come into view. */
const photosLoaded = (page: Page, toTop = false) =>
  page.evaluate(async (toTop) => {
    if (toTop) window.scrollTo(0, 0); // else the header is drawn in the middle
    for (const image of document.images) image.loading = "eager";
    await Promise.all([...document.images].map((i) => i.decode().catch(() => undefined)));
  }, toTop);

for (const [size, use] of Object.entries(SIZES)) {
  test.describe(size, () => {
    test.use(use);
    for (const [name, path] of Object.entries(SCREENS)) {
      test(name, async ({ page }) => {
        await page.goto(path.startsWith("/") ? path : "/operations");
        if (!path.startsWith("/")) {
          await page.getByRole("tabpanel").getByRole("link").first().click();
          await page.getByRole("heading", { name: "Your decision" }).waitFor();
        }
        await page.getByText("Loading…").waitFor({ state: "detached" });
        await photosLoaded(page);
        mkdirSync(`screenshots/${size}`, { recursive: true });
        await page.screenshot({ path: `screenshots/${size}/${name}.png`, fullPage: true });
        if (path === "/evaluation" || path === "/operations/dashboard") {
          await page.evaluate(() =>
            document.querySelectorAll("details").forEach((d) => (d.open = true)),
          );
          await photosLoaded(page);
          await page.screenshot({
            path: `screenshots/${size}/${name}-everything-open.png`,
            fullPage: true,
          });
        }
        if (path !== "/") return;
        await page.screenshot({ path: `screenshots/${size}/1a-first-view.png` });
        for (const [shot, label] of [
          ["1b-false-alarm", "False alarm"],
          ["1c-missed", "Missed defect"],
          ["1d-wrong-type", "Right to flag it, wrong type"],
        ]) {
          for (const board of await page
            .getByRole("group", { name: "Sample boards" })
            .getByRole("button")
            .all()) {
            await board.click();
            if (await page.getByText(label!, { exact: true }).isVisible()) break;
          }
          await photosLoaded(page);
          await page.screenshot({ path: `screenshots/${size}/${shot}.png` });
        }
        await page.getByText("Upload your own photo").click();
        await photosLoaded(page, true);
        await page.screenshot({ path: `screenshots/${size}/1e-upload.png`, fullPage: true });
      });
    }

    test("a live result, with answers played by the test", async ({ page }) => {
      const cors = { "access-control-allow-origin": "*", "access-control-allow-headers": "*" };
      const access = {
        admin: false,
        daily_limit: 5,
        remaining_today: 4,
        visitor_retention_days: 7,
      };
      const stored = samples[0]!.inspection;
      await page.route(`${API}/**`, async (route) => {
        const path = new URL(route.request().url()).pathname;
        if (path.endsWith("/heatmap")) return; // never answers, to show the wait
        const live = {
          ...stored,
          id: "live",
          source: "visitor",
          image_url: "/photo",
          heatmap_url: null,
          heatmap_status: "pending",
        };
        if (path === "/photo") return route.fulfill({ path: `public${stored.image_url}` });
        const body = path.endsWith("/access")
          ? access
          : path.endsWith("/product-lines")
            ? lines
            : path === "/health"
              ? { status: "ok", version: "t", anomaly_backend: "mock", vlm_backend: "mock" }
              : path.endsWith("/warmup")
                ? { status: "ready", seconds: 1 }
                : live;
        return route.fulfill({ headers: cors, json: body });
      });
      await page.goto("/");
      await page.getByRole("button", { name: "Run it live with Claude" }).click();
      await page.getByText("Generating heatmap…").waitFor();
      await photosLoaded(page, true);
      await page.screenshot({ path: `screenshots/${size}/1f-live-result.png`, fullPage: true });
    });
  });
}
