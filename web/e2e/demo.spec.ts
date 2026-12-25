import { readFileSync } from "node:fs";

import AxeBuilder from "@axe-core/playwright";
import { expect, type Page, test } from "@playwright/test";

const SCREENS = ["/", "/operations", "/operations/dashboard", "/evaluation", "/settings"];

const loaded = (page: Page) => expect(page.getByText("Loading…")).toHaveCount(0);
const sample = (page: Page, number: number) =>
  page
    .getByRole("group", { name: "Sample boards" })
    .getByRole("button", { name: new RegExp(`^Board ${number},`) });

async function openFirstPending(page: Page) {
  await page.goto("/operations");
  await page.getByRole("tabpanel").getByRole("link").first().click();
  await expect(page.getByRole("heading", { name: "Your decision" })).toBeVisible();
}

async function violations(page: Page) {
  const found = (await new AxeBuilder({ page }).analyze()).violations;
  return found.map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join(" ")}`);
}

test.describe("every screen", () => {
  for (const path of SCREENS) {
    test(`${path} works without a backend`, async ({ page }) => {
      const errors: string[] = [];
      page.on("pageerror", (e) => errors.push(e.message));
      await page.goto(path);
      await loaded(page);
      const footer = page.getByRole("contentinfo");
      await expect(footer.getByText(/fictional client/)).toBeVisible();
      await expect(footer.getByRole("link", { name: "CC BY 4.0" })).toBeVisible();

      const width = await page.evaluate(() => [document.documentElement.scrollWidth, innerWidth]);
      expect(width[0], "nothing is wider than the screen").toBeLessThanOrEqual(width[1]!);
      expect(await violations(page)).toEqual([]);

      // What is folded has to be right too.
      await page.evaluate(() =>
        document.querySelectorAll("details").forEach((d) => (d.open = true)),
      );
      const open = await page.evaluate(() => [document.documentElement.scrollWidth, innerWidth]);
      expect(open[0], "nor when everything is open").toBeLessThanOrEqual(open[1]!);
      expect(await violations(page)).toEqual([]);
      expect(errors).toEqual([]);
    });
  }

  test("a board in review is accessible too", async ({ page }) => {
    await openFirstPending(page);
    expect(await violations(page)).toEqual([]);
  });
});

test("the first screen already shows a result, and the gallery changes it in place", async ({
  page,
}) => {
  await page.goto("/");
  const result = page.getByRole("region", { name: "Stored result from the evaluation" });
  await expect(sample(page, 1)).toHaveAttribute("aria-pressed", "true");
  await expect(result.getByText("Defect", { exact: true })).toBeVisible();
  await expect(result.getByText("Bent", { exact: true })).toBeVisible();
  await expect(result.getByText("Correct", { exact: true })).toBeVisible();
  await expect(page.getByRole("img", { name: /^Heatmap over the photo/ })).toBeVisible();

  const cost = page.getByText(/^\$0\.\d{4}$/);
  await expect(cost).toBeHidden();
  await page.getByText("Technical details").click();
  await expect(cost).toBeVisible();

  const outcomes: string[] = [];
  for (let n = 1; n <= 12; n++) {
    await sample(page, n).click();
    await expect(sample(page, n)).toHaveAttribute("aria-pressed", "true");
    const label = result.getByText(
      /^(Correct|Right to flag it, wrong type|False alarm|Missed defect)$/,
    );
    outcomes.push((await label.textContent())!);
  }
  await expect(page).toHaveURL(/\/$/);
  expect(outcomes.filter((o) => o === "Correct")).toHaveLength(9);
  expect(new Set(outcomes).size).toBe(4);
  await page.getByRole("link", { name: "See the real numbers" }).click();
  await expect(page).toHaveURL(/\/evaluation$/);
});

test("the gallery does not say which boards are defective", async ({ page }) => {
  await page.goto("/");
  const names = await page
    .getByRole("group", { name: "Sample boards" })
    .getByRole("button")
    .evaluateAll((all) => all.map((b) => b.getAttribute("aria-label")! + b.textContent));
  expect(names).toHaveLength(12);
  expect(names.join(" ")).not.toMatch(/bent|melt|missing|scratch|burnt|good|defect/i);
});

test("without a backend, live inspection says it is off and the samples still work", async ({
  page,
}) => {
  await page.clock.install();
  await page.goto("/");
  // At first it is only starting, which is what a backend that was asleep looks like.
  await expect(page.getByText("Starting the live backend…").first()).toBeVisible();
  for (let i = 0; i < 40; i++) await page.clock.runFor(3_000);
  await expect(page.getByText("Live inspection is off right now.").first()).toBeVisible();
  await expect(page.getByRole("button", { name: "Run it live with Claude" })).toBeDisabled();
  await sample(page, 2).click();
  await expect(page.getByText("No heatmap: only flagged boards get one.")).toBeVisible();
});

test("the sample photos can be downloaded with their labels", async ({ page }) => {
  await page.goto("/");
  const download = page.waitForEvent("download");
  await page.getByRole("link", { name: "Download the photos" }).click();
  const zip = readFileSync(await (await download).path());
  expect(zip.subarray(0, 4).toString("latin1")).toBe("PK\u0003\u0004");
  expect(zip.readUInt16LE(zip.length - 12)).toBe(14); // 12 photos, the labels and the license
  expect(zip.includes("CC BY 4.0")).toBe(true);
  expect(zip.includes("board-01-pcb1.jpg,pcb1,bent")).toBe(true);
});

test("the heatmap is a layer that can be hidden", async ({ page }) => {
  await openFirstPending(page);
  const layer = page.getByRole("img", { name: /^Heatmap over the photo/ });
  await expect(layer).toBeVisible();
  await expect(page.getByText("Visual aid only.")).toBeVisible();
  await page.getByRole("switch", { name: "Heatmap" }).click();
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

  await page.goto("/operations");
  await expect(page.getByRole("tab", { name: "Waiting (8)" })).toBeVisible();
  await page.getByRole("tab", { name: "Reviewed (59)" }).click();
  await page.getByRole("button", { name: "Undo my decisions" }).click();
  await expect(page.getByRole("tab", { name: "Waiting (9)" })).toBeVisible();
});

test("the queue goes from oldest to newest", async ({ page }) => {
  await page.goto("/operations");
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
  await page.goto("/operations/dashboard");
  await expect(page.getByRole("definition").filter({ hasText: /^312$/ })).toBeVisible();
  await page.getByText("All the numbers").click();
  await expect(page.getByText("Flags confirmed by operator")).toBeVisible();
  await expect(page.getByText(/average of this demo sample/)).toBeVisible();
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

test("the evaluation shows the conclusions first and keeps every table", async ({ page }) => {
  await page.goto("/evaluation");
  await expect(page.getByRole("region", { name: "Conclusions" })).toContainText("279 of 280");
  const table = page.getByRole("region", { name: "Results by mode" });
  await expect(table).toBeHidden();
  await page.getByText("Results by mode", { exact: true }).click();
  const row = table.getByRole("row", { name: /vlm_fewshot/ });
  await expect(row).toContainText("99.6%");
  await expect(row).toContainText("12.1%");
  await expect(row).toContainText("$0.0078");
  await expect(page.getByRole("link", { name: /decisions\.md/ })).toHaveAttribute(
    "href",
    /docs\/decisions\.md$/,
  );
});

test("the menu has three places and settings is not one of them", async ({ page }) => {
  await page.goto("/");
  const menu = page.getByRole("navigation", { name: "Main" });
  await expect(menu.getByRole("link")).toHaveText(["Try it", "Operations", "How it was evaluated"]);
  await menu.getByRole("link", { name: "Operations" }).click();
  await expect(page).toHaveURL(/\/operations$/);
  await page.getByRole("link", { name: "Dashboard" }).click();
  await expect(page).toHaveURL(/\/operations\/dashboard$/);
  await page.getByRole("contentinfo").getByRole("link", { name: "Admin" }).click();
  await expect(page).toHaveURL(/\/settings$/);
  await expect(page.getByRole("button", { name: "Save changes" })).toHaveCount(0);
});

test("the old addresses still work", async ({ page }) => {
  for (const [from, to] of [
    ["/inspect", "/"],
    ["/review", "/operations"],
    ["/dashboard", "/operations/dashboard"],
    ["/results", "/evaluation"],
  ]) {
    await page.goto(from!);
    expect(new URL(page.url()).pathname).toBe(to);
  }
});
