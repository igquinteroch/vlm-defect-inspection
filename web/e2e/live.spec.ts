import { expect, type Page, type Route, test } from "@playwright/test";

import { API } from "../playwright.config";
import lines from "../src/demo/product-lines.json" with { type: "json" };
import inspections from "../src/demo/inspections.json" with { type: "json" };

/** The live mode against a backend played by the test. No model is called. */

const cors = { "access-control-allow-origin": "*", "access-control-allow-headers": "*" };
const json = (route: Route, body: unknown, status = 200) =>
  route.fulfill({ status, headers: cors, json: body });
const example = inspections.find((i) => i.review_status === "pending")!;
const board = (change: object) => ({
  ...example,
  source: "live",
  image_url: "/photo",
  heatmap_url: null,
  ...change,
});

/** What GET /access answers outside a public demo, and to a visitor of one. */
const OWNER = {
  admin: true,
  daily_limit: null,
  remaining_today: null,
  visitor_retention_days: null,
};
const visitor = (remaining: number) => ({
  admin: false,
  daily_limit: 5,
  remaining_today: remaining,
  visitor_retention_days: 7,
});

async function startLive(
  page: Page,
  isMobile: boolean,
  api: (route: Route, path: string) => unknown,
  access: (route: Route) => object | null = () => OWNER,
  warmUp: () => Promise<void> | void = () => {},
) {
  await page.route(`${API}/**`, async (route) => {
    const path = new URL(route.request().url()).pathname;
    if (route.request().method() === "OPTIONS") {
      return route.fulfill({
        status: 204,
        headers: { ...cors, "access-control-allow-methods": "*" },
      });
    }
    if (path === "/api/v1/warmup") {
      await warmUp();
      return json(route, { status: "ready", seconds: 1 });
    }
    if (path === "/health") {
      return json(route, {
        status: "ok",
        version: "t",
        anomaly_backend: "mock",
        vlm_backend: "mock",
      });
    }
    if (path === "/api/v1/access") {
      const answer = access(route);
      return answer
        ? json(route, answer)
        : json(route, { detail: "The administration token is not correct." }, 401);
    }
    if (path === "/api/v1/product-lines") return json(route, lines);
    if (path === "/photo") return route.fulfill({ path: `public${example.image_url}` });
    return api(route, path);
  });
  await page.goto("/inspect");
  if (isMobile) await page.getByRole("button", { name: "Open menu" }).click();
  await page.getByRole("radio", { name: "Live" }).click();
  if (isMobile) await page.keyboard.press("Escape");
  await expect(page.getByText("Live backend, fictional client.")).toBeVisible();
}

const photos = (...names: string[]) =>
  names.map((name) => ({ name, mimeType: "image/png", buffer: Buffer.from(name) }));

test("a batch goes one board at a time and failed boards can be sent again", async ({
  page,
  isMobile,
}) => {
  const sent: string[] = [];
  let open = 0;
  await startLive(page, isMobile, async (route, path) => {
    if (path === "/api/v1/batches") {
      expect(route.request().postDataJSON()).toMatchObject({
        product_line_id: "pcb1",
        expected_boards: 3,
      });
      return json(route, { id: "batch-1" }, 201);
    }
    if (path.endsWith("/retry")) {
      sent.push("retry");
      return json(
        route,
        board({ id: "2", board_ref: "b.png", verdict: "ok", review_status: "not_required" }),
      );
    }
    const body = route.request().postDataBuffer()!.toString();
    const ref = /name="board_ref"\s+(.+?)\r/.exec(body)![1]!;
    expect(body).toContain("batch-1");
    expect(++open, "only one request at a time").toBe(1);
    sent.push(ref);
    await new Promise((resolve) => setTimeout(resolve, 100));
    open--;
    const failed = ref === "b.png";
    return json(
      route,
      board({
        id: String(sent.length),
        board_ref: ref,
        ...(failed && { status: "failed", verdict: null, error: "Timeout" }),
      }),
      201,
    );
  });

  await page
    .locator("input[type=file]")
    .setInputFiles([
      ...photos("a.png", "b.png", "a.png"),
      { name: "notes.txt", mimeType: "text/plain", buffer: Buffer.from("x") },
    ]);
  await expect(page.getByText("notes.txt: not a JPEG or PNG photo")).toBeVisible();
  await page.getByRole("button", { name: "Inspect 3 boards" }).click();
  await expect(page.getByText("3 of 3 inspected")).toBeVisible();
  expect(sent).toEqual(["a.png", "b.png", "a.png (2)"]);

  await page.getByRole("button", { name: "Send 1 board again" }).click();
  await expect(page.getByRole("button", { name: /^b\.png\s*OK$/ })).toBeVisible();
  expect(sent.at(-1)).toBe("retry");
  await expect(page.getByRole("button", { name: /^Send/ })).toHaveCount(0);
});

test("if the backend stops, the app says so and goes back to the demo", async ({
  page,
  isMobile,
}) => {
  await startLive(page, isMobile, (route) => route.abort());
  await page.locator("input[type=file]").setInputFiles(photos("a.png"));
  await page.getByRole("button", { name: "Inspect 1 board" }).click();
  await expect(page.getByText("The backend did not respond.")).toBeVisible();

  if (isMobile) await page.getByRole("button", { name: "Open menu" }).click();
  await page.getByRole("navigation").getByRole("link", { name: "Review queue" }).click();
  await expect(page.getByText("This could not be loaded")).toBeVisible();
  await page.getByRole("button", { name: "Go back to demo data" }).click();
  await expect(page.getByRole("tab", { name: "Waiting (9)" })).toBeVisible();
});

test("settings send only valid changes", async ({ page, isMobile }) => {
  let body: unknown;
  await startLive(page, isMobile, (route) => {
    body = route.request().postDataJSON();
    return json(route, { ...lines[0], mode: "hybrid", updated_at: "2026-12-24T20:00:00Z" });
  });
  if (isMobile) await page.getByRole("button", { name: "Open menu" }).click();
  await page.getByRole("navigation").getByRole("link", { name: "Settings" }).click();
  await page.getByRole("radio", { name: /hybrid/ }).check();
  await page.getByLabel("PatchCore threshold").fill("0.45");
  await page.getByRole("button", { name: "Remove missing" }).click();
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect.poll(() => body).toMatchObject({ mode: "hybrid", anomaly_threshold: 0.45 });
  expect((body as { defect_types: { id: string }[] }).defect_types.map((t) => t.id)).toEqual([
    "bent",
    "melt",
    "scratch",
  ]);
});

test("a visitor sees the privacy notice and cannot send more than the limit", async ({
  page,
  isMobile,
}) => {
  let left = 2;
  let sent = 0;
  await startLive(
    page,
    isMobile,
    (route, path) => {
      if (path === "/api/v1/batches") return json(route, { id: "batch-1" }, 201);
      sent++;
      if (sent === 2) {
        left = 0; // somebody else used the last shared one
        return json(route, { detail: "Used up for today." }, 429);
      }
      left--;
      return json(route, board({ id: String(sent), source: "visitor" }), 201);
    },
    () => visitor(left),
  );
  await expect(page.getByText("Do not upload private images")).toBeVisible();
  await expect(page.getByText(/deleted after 7 days/)).toBeVisible();
  await expect(page.getByText("You can inspect 2 more boards today.")).toBeVisible();

  await page.locator("input[type=file]").setInputFiles(photos("a.png", "b.png", "c.png"));
  await expect(page.getByText("1 left out: over today's limit")).toBeVisible();
  await page.getByRole("button", { name: "Inspect 2 boards" }).click();
  await expect(page.getByText("Used up for today.")).toBeVisible();
  await expect(page.getByText("1 of 2 inspected")).toBeVisible();

  await page.getByRole("button", { name: "Inspect other boards" }).click();
  await expect(page.getByText(/No live inspections left today/)).toBeVisible();
  await expect(page.locator("input[type=file]")).toHaveCount(0);
});

test("settings unlock with the administration token", async ({ page, isMobile }) => {
  const authorized = (route: Route) => route.request().headers().authorization === "Bearer good";
  await startLive(
    page,
    isMobile,
    (route) => route.abort(),
    (route) => {
      if (!route.request().headers().authorization) return visitor(5);
      return authorized(route) ? { ...OWNER, visitor_retention_days: 7 } : null;
    },
  );
  if (isMobile) await page.getByRole("button", { name: "Open menu" }).click();
  await page.getByRole("navigation").getByRole("link", { name: "Settings" }).click();
  await expect(page.getByText("Read only for visitors")).toBeVisible();
  await expect(page.getByLabel("PatchCore threshold")).toBeDisabled();

  await page.getByLabel("Administration token").fill("bad");
  await page.getByRole("button", { name: "Unlock" }).click();
  await expect(page.getByText("The administration token is not correct.")).toBeVisible();
  await page.getByLabel("Administration token").fill("good");
  await page.getByRole("button", { name: "Unlock" }).click();
  await expect(page.getByRole("button", { name: "Save changes" })).toBeVisible();
  await expect(page.getByLabel("PatchCore threshold")).toBeEnabled();
});

test("live mode turns on by itself when the backend wakes up", async ({ page }) => {
  let awake = false;
  await page.route(`${API}/health`, (route) =>
    awake
      ? json(route, { status: "ok", version: "t", anomaly_backend: "mock", vlm_backend: "mock" })
      : route.abort(),
  );
  await page.goto("/inspect");
  await expect(page.getByRole("main").getByText("Activating live mode…")).toBeVisible();
  awake = true;
  await expect(page.getByRole("button", { name: "Switch to live" })).toBeVisible();
});

test("the analysis is prepared once per session, and the screen says it", async ({
  page,
  isMobile,
}) => {
  let signals = 0;
  let ready = () => {};
  const loaded = new Promise<void>((resolve) => (ready = resolve));
  const start = () =>
    startLive(
      page,
      isMobile,
      (route) => route.abort(),
      () => visitor(5),
      () => {
        signals++;
        return loaded;
      },
    );
  await start();
  const notice = page.getByRole("main").getByText("Preparing the analysis…");
  await expect(notice).toBeVisible();
  await expect(page.locator("input[type=file]")).toBeEnabled(); // no need to wait to choose
  await expect(page.getByText("You can inspect 5 more boards today.")).toBeVisible();
  ready();
  await expect(notice).toHaveCount(0);

  if (isMobile) await page.getByRole("button", { name: "Open menu" }).click();
  await page.getByRole("radio", { name: "Demo" }).click();
  await page.getByRole("radio", { name: "Live" }).click();
  await page.unrouteAll();
  await start(); // the page loads again in the same tab
  await expect(page.getByText("You can inspect 5 more boards today.")).toBeVisible();
  expect(signals).toBe(1);
});
