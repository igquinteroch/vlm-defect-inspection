import { expect, type Page, type Route, test } from "@playwright/test";

import { API } from "../playwright.config";
import lines from "../src/demo/product-lines.json" with { type: "json" };
import samples from "../src/demo/samples.json" with { type: "json" };
import inspections from "../src/demo/inspections.json" with { type: "json" };

/** Real inspections against a backend played by the test. No model is called. */

const cors = { "access-control-allow-origin": "*", "access-control-allow-headers": "*" };
const json = (route: Route, body: unknown, status = 200) =>
  route.fulfill({ status, headers: cors, json: body });
// The API does not translate: `undefined` is left out of the JSON.
const example = {
  ...inspections.find((i) => i.review_status === "pending")!,
  report_es: undefined,
};
const board = (change: object) => ({
  ...example,
  source: "live",
  image_url: "/photo",
  heatmap_url: null,
  heatmap_status: "pending",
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
const HEALTH = { status: "ok", version: "t", anomaly_backend: "mock", vlm_backend: "mock" };

async function openLive(
  page: Page,
  path: string,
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
    if (path === "/health") return json(route, HEALTH);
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
  await page.goto(path);
}

const photos = (...names: string[]) =>
  names.map((name) => ({ name, mimeType: "image/png", buffer: Buffer.from(name) }));
const heatmap = (id: string) =>
  board({ id, heatmap_status: "ready", heatmap_url: "/photo", anomaly_score: 0.7 });

test("a sample runs live: the verdict comes first, then the heatmap", async ({ page }) => {
  let left = 5;
  let sent = 0;
  let finish = () => {};
  const ready = new Promise<void>((resolve) => (finish = resolve));
  await openLive(
    page,
    "/",
    async (route, path) => {
      if (path === "/api/v1/inspections/live-1/heatmap") {
        await ready;
        return json(route, heatmap("live-1"));
      }
      sent++;
      left--;
      const body = route.request().postDataBuffer()!;
      expect(body.includes("board-01-pcb1.jpg")).toBe(true);
      expect(body.length, "the original photo, not the reduced one").toBeGreaterThan(200_000);
      return json(route, board({ id: "live-1", source: "visitor" }), 201);
    },
    () => visitor(left),
  );
  await expect(page.getByText("5 live inspections left today.").first()).toBeVisible();
  await page.getByRole("button", { name: "Run it live" }).click();

  const result = page.getByRole("region", { name: "Live result, just now" });
  await expect(result.getByText("Defect", { exact: true })).toBeVisible();
  await expect(result.getByText("What the board really has:")).toBeVisible();
  // The stored one is a single line that opens.
  const stored = page.locator("details").filter({ hasText: /stored evaluation result/ });
  const report = stored.getByText(samples[0]!.inspection.description!);
  await expect(report).toBeHidden();
  await stored.locator("summary").click();
  await expect(report).toBeVisible();
  await expect(page.getByText("Generating heatmap…")).toBeVisible();
  await expect(page.getByText("4 live inspections left today.").first()).toBeVisible();
  finish();
  await expect(page.getByRole("img", { name: /^Heatmap over the photo/ })).toBeVisible();
  await expect(page.getByText("Generating heatmap…")).toHaveCount(0);

  // Coming back to the board shows the same result: it is not paid for twice.
  const gallery = page.getByRole("group", { name: "Sample boards" });
  await gallery.getByRole("button", { name: /Board 2$/ }).click();
  await gallery.getByRole("button", { name: /Board 1$/ }).click();
  await expect(result).toBeVisible();
  expect(sent).toBe(1);
});

test("a heatmap that fails can be asked for again, and the verdict stays", async ({ page }) => {
  let tries = 0;
  await openLive(page, "/", (route, path) =>
    path.endsWith("/heatmap")
      ? ++tries === 1
        ? json(route, { detail: "The heatmap could not be made." }, 503)
        : json(route, heatmap("live-1"))
      : json(route, board({ id: "live-1" }), 201),
  );
  await page.getByRole("button", { name: "Run it live" }).click();
  await expect(page.getByText("The heatmap could not be made.")).toBeVisible();
  await expect(page.getByRole("region", { name: "Live result, just now" })).toBeVisible();
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(page.getByRole("img", { name: /^Heatmap over the photo/ })).toBeVisible();
});

test("a line in hybrid mode says that the verdict waits for PatchCore", async ({ page }) => {
  let answer = () => {};
  const waiting = new Promise<void>((resolve) => (answer = resolve));
  await openLive(page, "/", async (route) => {
    await waiting;
    return json(route, board({ id: "h", mode: "hybrid", heatmap_status: "ready" }), 201);
  });
  await page.unroute(`${API}/api/v1/product-lines`);
  await page.route(`${API}/api/v1/product-lines`, (route) =>
    json(
      route,
      lines.map((l) => ({ ...l, mode: "hybrid" })),
    ),
  );
  await page.getByRole("button", { name: "Run it live" }).click();
  await expect(page.getByText("Comparing the board with good ones first…")).toBeVisible();
  answer();
  await expect(page.getByRole("region", { name: "Live result, just now" })).toBeVisible();
});

test("a visitor uploads a photo, with the privacy notice and the limit", async ({ page }) => {
  let left = 1;
  await openLive(
    page,
    "/",
    (route) => {
      const body = route.request().postDataBuffer()!.toString();
      expect(body).toContain("pcb3");
      left--;
      const good = { verdict: "ok", review_status: "not_required", heatmap_status: "not_needed" };
      return json(route, board({ id: "mine", source: "visitor", ...good }), 201);
    },
    () => visitor(left),
  );
  await page.getByText("Upload your own photo").click();
  await expect(page.getByText("Do not upload private images")).toBeVisible();
  await expect(page.getByText(/deletes it after 7 days/)).toBeVisible();
  await page.getByRole("radio", { name: "PCB3" }).click();
  const input = page.locator("input[type=file]");
  await input.setInputFiles({ name: "a.txt", mimeType: "text/plain", buffer: Buffer.from("x") });
  await expect(page.getByText("a.txt: not a JPEG or PNG photo")).toBeVisible();
  await input.setInputFiles(photos("mine.png"));
  await page.getByRole("button", { name: "Inspect this photo" }).click();

  await expect(page.getByRole("region", { name: "Live result, just now" })).toBeVisible();
  await expect(page.getByText("What the board really has:")).toHaveCount(1); // only the sample has one
  await page.getByRole("button", { name: "Inspect another photo" }).click();
  await expect(page.getByText(/No live inspections left today/).first()).toBeVisible();
  await expect(page.getByRole("button", { name: "Inspect this photo" })).toBeDisabled();
  await expect(page.getByRole("button", { name: "Run it live" })).toBeDisabled();
});

test("if the inspection fails, the stored result is still there", async ({ page }) => {
  await openLive(
    page,
    "/",
    (route) => json(route, { detail: "Used up for today." }, 429),
    () => visitor(5),
  );
  await page.getByRole("button", { name: "Run it live" }).click();
  await expect(page.getByText("Used up for today.")).toBeVisible();
  await expect(
    page.getByRole("region", { name: "Stored result from the evaluation" }),
  ).toBeVisible();
});

test("live inspection turns on by itself when the backend wakes up", async ({ page }) => {
  let awake = false;
  await page.route(`${API}/health`, (route) => (awake ? json(route, HEALTH) : route.abort()));
  await page.route(`${API}/api/v1/access`, (route) => json(route, visitor(5)));
  await page.goto("/");
  await expect(page.getByText("Starting the live system…").first()).toBeVisible();
  awake = true;
  await expect(page.getByText("5 live inspections left today.").first()).toBeVisible();
});

test("the models are prepared once per session, when a sample is chosen", async ({ page }) => {
  let signals = 0;
  const open = () =>
    openLive(
      page,
      "/",
      (route) => route.abort(),
      () => visitor(5),
      () => void signals++,
    );
  const choose = (n: number) =>
    page
      .getByRole("group", { name: "Sample boards" })
      .getByRole("button", { name: new RegExp(`Board ${n}$`) })
      .click();
  await open();
  await expect(page.getByText("5 live inspections left today.").first()).toBeVisible();
  expect(signals, "looking at the page costs nothing").toBe(0);
  await choose(3);
  await expect.poll(() => signals).toBe(1);
  await choose(4);
  await expect
    .poll(() => page.evaluate(() => sessionStorage.getItem("vlm-inspection-warmed-up")))
    .not.toBeNull();
  await page.unrouteAll();
  await open(); // the page loads again in the same tab
  await expect(page.getByText("5 live inspections left today.").first()).toBeVisible();
  await choose(5);
  await page.getByText("Upload your own photo").click();
  expect(signals).toBe(1);
});

test("after a cold start, the wait is explained", async ({ page }) => {
  let ready = () => {};
  const loaded = new Promise<void>((resolve) => (ready = resolve));
  await openLive(
    page,
    "/",
    async (route) => {
      await loaded;
      return json(route, board({ id: "slow", heatmap_status: "ready" }), 201);
    },
    () => visitor(5),
    () => loaded,
  );
  await page.getByRole("button", { name: "Run it live" }).click();
  await expect(page.getByText(/this verdict can take half a minute/)).toBeVisible();
  ready();
  await expect(page.getByRole("region", { name: "Live result, just now" })).toBeVisible();
});

test("visitors see demo data in Operations, and no batch upload", async ({ page }) => {
  await openLive(
    page,
    "/operations",
    (route) => route.abort(),
    () => visitor(5),
  );
  await expect(page.getByText("Demo data, fictional client.")).toBeVisible();
  await expect(page.getByRole("tab", { name: "Waiting (9)" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Upload a batch" })).toHaveCount(0);
  await page.goto("/operations/batch");
  await expect(page.getByText("This needs the administration token")).toBeVisible();
});

test("a batch goes one board at a time and failed boards can be sent again", async ({ page }) => {
  const sent: string[] = [];
  let open = 0;
  await openLive(page, "/operations/batch", async (route, path) => {
    if (path === "/api/v1/batches") {
      expect(route.request().postDataJSON()).toMatchObject({
        product_line_id: "pcb1",
        expected_boards: 3,
      });
      return json(route, { id: "batch-1" }, 201);
    }
    if (path.endsWith("/heatmap")) return json(route, heatmap("1")); // not part of the queue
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

test("with the token, a backend that stops is an error and not demo data", async ({ page }) => {
  await openLive(page, "/operations", (route) => route.abort());
  await expect(page.getByText("Live data, fictional client.")).toBeVisible();
  await expect(page.getByText("This could not be loaded")).toBeVisible();
  await expect(page.getByRole("button", { name: "Try again" })).toBeVisible();
});

test("settings send only valid changes", async ({ page }) => {
  let body: unknown;
  await openLive(page, "/settings", (route) => {
    body = route.request().postDataJSON();
    return json(route, { ...lines[0], mode: "hybrid", updated_at: "2026-12-24T20:00:00Z" });
  });
  await page.getByRole("radio", { name: /Filter first/ }).check();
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

test("settings unlock with the administration token", async ({ page }) => {
  const authorized = (route: Route) => route.request().headers().authorization === "Bearer good";
  await openLive(
    page,
    "/settings",
    (route) => route.abort(),
    (route) => {
      if (!route.request().headers().authorization) return visitor(5);
      return authorized(route) ? { ...OWNER, visitor_retention_days: 7 } : null;
    },
  );
  await expect(page.getByText("For administrators")).toBeVisible();
  await expect(page.getByLabel("PatchCore threshold")).toHaveCount(0);

  await page.getByLabel("Administration token").fill("bad");
  await page.getByRole("button", { name: "Unlock" }).click();
  await expect(page.getByText("The administration token is not correct.")).toBeVisible();
  await page.getByLabel("Administration token").fill("good");
  await page.getByRole("button", { name: "Unlock" }).click();
  await expect(page.getByRole("button", { name: "Save changes" })).toBeVisible();
  const footer = page.getByRole("contentinfo");
  await footer.getByRole("button", { name: "Sign out" }).click();
  await expect(page.getByRole("button", { name: "Save changes" })).toHaveCount(0);
  await expect(footer.getByRole("link", { name: "Admin" })).toBeVisible();
});

test("the line about the stored result says when the two differ", async ({ page }) => {
  const stored = samples[0]!.inspection;
  let change: object = {};
  await openLive(page, "/", (route, path) =>
    path.endsWith("/heatmap")
      ? json(route, heatmap("x"))
      : json(route, board({ id: "x", verdict: "defect", defect_type: "bent", ...change }), 201),
  );
  expect(stored.defect_type).toBe("bent");
  for (const [answer, line] of [
    [{}, "Same verdict as the stored evaluation result"],
    [{ defect_type: "extra" }, /which named another defect: bent part$/],
    [{ verdict: "ok", defect_type: null }, /^Different from .* which said “Defect”$/],
  ] as const) {
    change = answer;
    await page.getByRole("button", { name: /^(Run it live|Run it again)$/ }).click();
    await expect(page.getByText(line, { exact: true })).toBeVisible();
    await page.reload();
  }
});

test("in Spanish, a live report stays in English and says why", async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("vlm-inspection-lang", "es"));
  await openLive(page, "/", (route) => json(route, board({ id: "es" }), 201));
  await page.getByRole("button", { name: "Probar en vivo" }).click();
  const result = page.getByRole("region", { name: /^Resultado en vivo/ });
  await expect(result.locator("span[lang=en]")).toHaveText(example.description!);
  await expect(result.getByText(/El modelo escribe sus reportes en inglés/)).toBeVisible();
});
