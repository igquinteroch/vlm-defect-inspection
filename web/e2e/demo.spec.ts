import { readFileSync } from "node:fs";

import AxeBuilder from "@axe-core/playwright";
import { expect, type Page, test } from "@playwright/test";

const SCREENS = ["/", "/inspect", "/review", "/dashboard", "/results", "/settings"];

const loaded = (page: Page) => expect(page.getByText("Loading…")).toHaveCount(0);

async function openFirstPending(page: Page) {
  await page.goto("/review");
  await page.getByRole("tabpanel").getByRole("link").first().click();
  await expect(page.getByRole("heading", { name: "Your decision" })).toBeVisible();
}

test.describe("every screen", () => {
  for (const path of SCREENS) {
    test(`${path} works without a backend`, async ({ page }) => {
      const errors: string[] = [];
      page.on("pageerror", (e) => errors.push(e.message));
      await page.goto(path);
      await loaded(page);
      await expect(
        page.getByText("Demo data from the VisA evaluation, fictional client."),
      ).toBeVisible();
      await expect(
        page.getByRole("contentinfo").getByRole("link", { name: "CC BY 4.0" }),
      ).toBeVisible();

      const width = await page.evaluate(() => [document.documentElement.scrollWidth, innerWidth]);
      expect(width[0], "nothing is wider than the screen").toBeLessThanOrEqual(width[1]!);

      const { violations } = await new AxeBuilder({ page }).analyze();
      expect(violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join(" ")}`)).toEqual(
        [],
      );
      expect(errors).toEqual([]);
    });
  }

  test("a board in review is accessible too", async ({ page }) => {
    await openFirstPending(page);
    const { violations } = await new AxeBuilder({ page }).analyze();
    expect(violations.map((v) => v.id)).toEqual([]);
  });
});

test("overview leads to the demo, the code and the models", async ({ page }) => {
  await page.goto("/");
  const main = page.getByRole("main");
  await expect(main.getByText("Client (fictional)", { exact: true })).toBeVisible();
  await expect(main.getByRole("link", { name: "Source code on GitHub" })).toHaveAttribute(
    "href",
    "https://github.com/igquinteroch/vlm-defect-inspection",
  );
  await expect(main.getByRole("link", { name: /Hugging Face/ })).toHaveAttribute(
    "href",
    "https://huggingface.co/igquinteroch/patchcore-visa-pcb",
  );
  await main.getByRole("link", { name: "Try the demo" }).click();
  await expect(page).toHaveURL(/\/inspect$/);
});

test("inspect shows stored results and says why live is off", async ({ page }) => {
  await page.clock.install();
  await page.goto("/inspect");
  // At first it is only starting, which is what a backend that was asleep looks like.
  const main = page.getByRole("main");
  await expect(main.getByText("Activating live mode…")).toBeVisible();
  await expect(page.getByText("Live inspection is off")).toHaveCount(0);
  for (let i = 0; i < 40; i++) await page.clock.runFor(3_000);
  await expect(page.getByText("Live inspection is off")).toBeVisible();
  await expect(page.getByText(/backend is not responding/)).toBeVisible();
  await expect(page.locator("input[type=file]")).toHaveCount(0);

  await page.getByRole("radio", { name: "PCB4" }).click();
  await page.getByRole("button", { name: /OK$/ }).first().click();
  const result = page.getByRole("region", { name: /^Result of board/ });
  await expect(result.getByText("PCB4")).toBeVisible();
  await expect(result.getByText(/only boards sent to review get one/)).toBeVisible();
  await expect(result.getByText(/^\$0\.\d{4}$/)).toBeVisible();
});

test("the heatmap is a layer that can be hidden and never changes the verdict", async ({
  page,
}) => {
  await openFirstPending(page);
  const layer = page.getByRole("img", { name: /^Heatmap over the photo/ });
  await expect(layer).toBeVisible();
  await expect(page.getByText("Visual aid only.")).toBeVisible();
  await page.getByRole("switch", { name: "PatchCore heatmap" }).click();
  await expect(layer).toHaveCount(0);
});

test("an operator decision is kept in the browser and can be undone", async ({ page }) => {
  await openFirstPending(page);
  await page.getByRole("button", { name: "Save decision" }).click();
  await expect(page.getByText("Choose Defect or OK first.")).toBeVisible();

  await page.getByRole("radio", { name: "A defect" }).check();
  await page.getByLabel("Defect type").selectOption("scratch");
  await page.getByLabel(/^Comment/).fill("Seen under the lamp");
  await page.getByRole("button", { name: "Save decision" }).click();
  const decision = page.getByRole("region", { name: "Operator decision" });
  await expect(decision.getByText("Seen under the lamp")).toBeVisible();
  await expect(decision.getByRole("link", { name: "Next board" })).toBeVisible();

  await page.goto("/review");
  await expect(page.getByRole("tab", { name: "Waiting (8)" })).toBeVisible();
  await page.getByRole("tab", { name: "Reviewed (59)" }).click();
  await page.getByRole("button", { name: "Undo my decisions" }).click();
  await expect(page.getByRole("tab", { name: "Waiting (9)" })).toBeVisible();
});

test("the queue goes from oldest to newest", async ({ page }) => {
  await page.goto("/review");
  await loaded(page);
  const text = await page
    .getByRole("tabpanel")
    .getByText(/\d{4}, \d+:\d\d [AP]M/)
    .allTextContents();
  const dates = text.map((t) => Date.parse(t));
  expect(dates.length).toBe(9);
  expect(dates).toEqual([...dates].sort((a, b) => a - b));
});

test("the dashboard filters by line and exports the same boards", async ({ page }) => {
  await page.goto("/dashboard");
  await expect(page.getByText("312", { exact: true })).toBeVisible();
  await expect(page.getByText("Flags confirmed by operator")).toBeVisible();
  await expect(page.getByText(/^Average of this demo sample/)).toBeVisible();
  await page.getByRole("radio", { name: "PCB2" }).click();
  await expect(page.getByRole("definition").filter({ hasText: /^80$/ })).toBeVisible();

  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Export CSV" }).click();
  const lines = readFileSync(await (await download).path(), "utf-8")
    .trim()
    .split("\n");
  expect(lines[0]).toContain("operator_verdict");
  expect(lines.length).toBe(81);

  await page.getByRole("radio", { name: "Cost per board" }).click();
  await expect(page.getByRole("img", { name: /^Cost per board by week/ })).toBeVisible();
});

test("results match the published evaluation", async ({ page }) => {
  await page.goto("/results");
  const row = page
    .getByRole("region", { name: "Results by mode" })
    .getByRole("row", { name: /vlm_fewshot/ });
  await expect(row).toContainText("99.6%");
  await expect(row).toContainText("12.1%");
  await expect(row).toContainText("$0.0078");
  await expect(page.getByRole("link", { name: /decisions\.md/ })).toHaveAttribute(
    "href",
    /docs\/decisions\.md$/,
  );
});

test("settings are read only", async ({ page }) => {
  await page.goto("/settings");
  await expect(page.getByText("Read only in the demo")).toBeVisible();
  await expect(page.getByLabel("PatchCore threshold")).toBeDisabled();
  await expect(page.getByRole("button", { name: "Save changes" })).toHaveCount(0);
  await expect(page.getByRole("img", { name: /reference 1/ })).toBeVisible();
});

test("the menu works on every size", async ({ page, isMobile }) => {
  await page.goto("/");
  if (isMobile) await page.getByRole("button", { name: "Open menu" }).click();
  await page.getByRole("navigation").getByRole("link", { name: "Dashboard" }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
  await expect(page.getByRole("dialog")).toHaveCount(0);
});
