import { readFileSync } from "node:fs";

import AxeBuilder from "@axe-core/playwright";
import { expect, type Page, test } from "@playwright/test";

import inspections from "../src/demo/inspections.json" with { type: "json" };
import samples from "../src/demo/samples.json" with { type: "json" };

const SCREENS = ["/", "/operations", "/operations/dashboard", "/evaluation", "/settings"];

const loaded = (page: Page) => expect(page.getByText(/^(Loading|Cargando)…$/)).toHaveCount(0);
const sample = (page: Page, number: number) =>
  page
    .getByRole("group", { name: "Sample boards" })
    .getByRole("button", { name: new RegExp(`· Board ${number}$`) });

async function openFirstPending(page: Page) {
  await page.goto("/operations");
  await page.getByRole("tabpanel").getByRole("link").first().click();
  await expect(page.getByRole("heading", { name: "Your decision" })).toBeVisible();
}

async function violations(page: Page) {
  const found = (await new AxeBuilder({ page }).analyze()).violations;
  return found.map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join(" ")}`);
}

/** Between the two, every colour and every text is checked. */
const LOOKS = [
  { lang: "en", colorScheme: "light", client: /fictional client/ },
  { lang: "es", colorScheme: "dark", client: /cliente ficticio/ },
] as const;

for (const { lang, colorScheme, client } of LOOKS) {
  test.describe(`every screen, ${lang} and ${colorScheme}`, () => {
    test.use({ colorScheme });
    test.beforeEach(({ page }) =>
      page.addInitScript((l) => localStorage.setItem("vlm-inspection-lang", l), lang),
    );
    for (const path of SCREENS) {
      test(`${path} works without a backend`, async ({ page }) => {
        const errors: string[] = [];
        page.on("pageerror", (e) => errors.push(e.message));
        await page.goto(path);
        await loaded(page);
        const footer = page.getByRole("contentinfo");
        await expect(footer.getByText(client)).toBeVisible();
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
      await page.goto("/operations");
      await page.getByRole("tabpanel").getByRole("link").first().click();
      await expect(page.locator("form")).toBeVisible();
      expect(await violations(page)).toEqual([]);
      await page.locator("input[value=defect]").check();
      expect(await violations(page)).toEqual([]);
    });

    test("the sample results are accessible too", async ({ page }) => {
      await page.goto("/");
      // One of each: right, no defect, missed, false alarm and wrong type.
      for (const board of await page.locator("[role=group] button[aria-label*=PCB]").all()) {
        await board.click();
        expect(await violations(page)).toEqual([]);
      }
    });
  });
}

test("the signature links to the author's site", async ({ page }) => {
  await page.goto("/");
  const signature = page.getByRole("banner").getByRole("link", { name: "by Ignacio Quintero" });
  await expect(signature).toHaveAttribute("href", "https://igquinteroch.com");
});

test("the theme follows the system until the visitor chooses one", async ({ page }) => {
  const dark = () =>
    page.evaluate(() => getComputedStyle(document.body).backgroundColor === "rgb(15, 22, 19)");
  await page.emulateMedia({ colorScheme: "light" });
  await page.goto("/");
  expect(await dark()).toBe(false);
  await page.emulateMedia({ colorScheme: "dark" });
  await expect.poll(dark).toBe(true);

  await page.getByRole("button", { name: "Use the light theme" }).click();
  await expect.poll(dark).toBe(false);
  await page.reload();
  expect(await dark()).toBe(false);

  // Back to what the system uses: from here it follows the system again.
  await page.getByRole("button", { name: "Use the dark theme" }).click();
  await expect.poll(dark).toBe(true);
  await page.emulateMedia({ colorScheme: "light" });
  await expect.poll(dark).toBe(false);
  await expect(page.getByRole("button", { name: "Use the dark theme" })).toBeVisible();
});

test("Spanish is kept on every page, with the stored reports translated", async ({ page }) => {
  await page.goto("/");
  const report = samples[0]!.inspection;
  const card = page.getByRole("region", { name: /^(Stored result|Resultado guardado)/ });
  await expect(page.locator("html")).toHaveAttribute("lang", "en");
  await expect(card.locator("span[lang=en]")).toHaveText(report.description!);
  await expect(page.getByText("Traducción automática")).toHaveCount(0);

  await page.getByRole("button", { name: "Español" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(/^La IA inspecciona/);
  await expect(page.getByText("Pieza doblada", { exact: true })).toBeVisible();
  await expect(card.locator("span[lang=es]")).toHaveText(report.report_es.description!);
  await expect(card.getByText("Traducción automática del reporte original")).toBeVisible();
  await card.getByRole("button", { name: "Ver el original" }).click();
  await expect(card.locator("span[lang=en]")).toHaveText(report.description!);
  await card.getByRole("button", { name: "Ver la traducción" }).click();
  await expect(card.locator("span[lang=es]")).toHaveText(report.report_es.description!);

  await page.getByRole("banner").getByRole("link", { name: "Operación" }).click();
  await expect(page).toHaveTitle("Cola de revisión · VLM Defect Inspection");
  await page.reload();
  await expect(page.getByRole("heading", { name: "Cola de revisión" })).toBeVisible();
  await expect(page.locator("html")).toHaveAttribute("lang", "es");
  await page.getByRole("tabpanel").getByRole("link").first().click();
  await page.getByRole("button", { name: "Guardar decisión" }).click();
  await expect(page.getByText("Primero elige Defecto o Está bien.")).toBeVisible();

  await page.getByRole("button", { name: "English" }).click();
  await expect(page.getByRole("button", { name: "Save decision" })).toBeVisible();
  await expect(page).toHaveTitle("Review a board · VLM Defect Inspection");
});

test("the first screen already shows a result, and the gallery changes it in place", async ({
  page,
}) => {
  await page.goto("/");
  const result = page.getByRole("region", { name: "Stored result from the evaluation" });
  await expect(sample(page, 1)).toHaveAttribute("aria-pressed", "true");
  await expect(result.getByText("Defect", { exact: true })).toBeVisible();
  await expect(result.getByText("Bent part", { exact: true })).toBeVisible();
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
      /^(Correct|Right to stop it, wrong defect named|False alarm|Missed defect)$/,
    );
    outcomes.push((await label.textContent())!);
  }
  expect(new Set(outcomes.slice(0, 4)), "the first row is all correct").toEqual(
    new Set(["Correct"]),
  );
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
  await expect(page.getByText("Starting the live system…").first()).toBeVisible();
  for (let i = 0; i < 40; i++) await page.clock.runFor(3_000);
  await expect(page.getByText("Live inspection is off right now.").first()).toBeVisible();
  await expect(page.getByRole("button", { name: "Run it live" })).toBeDisabled();
  await sample(page, 6).click(); // a good board
  await expect(page.getByText(/^No heatmap: only boards with a possible problem/)).toBeVisible();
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
  await expect(page.getByText("The operator agreed with the AI")).toBeVisible();
  await expect(page.getByText(/on average for these demo boards/)).toBeVisible();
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

test("the evaluation starts in plain words and keeps every table in one fold", async ({ page }) => {
  await page.goto("/evaluation");
  await expect(
    page.getByText(
      "We tested four approaches on 562 real board photos. The best one caught 279 of 280 defects.",
    ),
  ).toBeVisible();
  const cards = page.getByRole("region", { name: "The four approaches" }).locator("li");
  const numbers = await cards.evaluateAll((all) =>
    all.map((c) => [...c.querySelectorAll("h2, dd")].map((e) => e.textContent)),
  );
  expect(numbers).toEqual([
    ["AI alone", "7", "4"],
    ["AI with examples of good boards", "1", "12"],
    ["Anomaly detector alone", "12", "34"],
    ["Detector first, then AI", "19", "1"],
  ]);
  await expect(cards.filter({ hasText: "Used in this app" })).toHaveCount(1);
  await expect(cards.nth(1)).toContainText("Used in this app");
  await expect(
    cards.nth(2).getByRole("button", { name: "What is: Anomaly detector alone" }),
  ).toHaveAccessibleDescription(/measures how different.*PatchCore/);
  for (const text of [
    "We chose the approach that misses the fewest defects: a missed defect costs far more than a second look by a person.",
    "Combining both models looked promising, but it let 19 defects through.",
    "A person would check about 14 of every 100 boards instead of all of them (an estimate).",
    "Tested once, on photos the system had never seen, with rules set beforehand.",
  ]) {
    await expect(page.getByText(text, { exact: true })).toBeVisible();
  }
  // The technical names wait in the fold and in the ⓘ.
  expect(await page.locator("main").innerText()).not.toMatch(/PatchCore|Claude|recall|hybrid/i);

  await expect(page.locator("main summary").filter({ visible: true })).toHaveCount(1);
  const table = page.getByRole("region", { name: "Results of each way of inspecting" });
  await expect(table).toBeHidden();
  await page.getByText("For technical readers", { exact: true }).click();
  for (const name of [
    "The client's goals and the estimate",
    "Defects caught against false alarms",
    "Results for each model of board",
    "Why filtering first missed more defects",
    "How much the threshold matters",
    "How each model of board is inspected",
    "The client and how the work is done",
    "How it was measured",
  ]) {
    await expect(page.getByRole("heading", { level: 3, name })).toBeVisible();
  }
  await expect(table.getByRole("row", { name: /Opus 5\.6/ })).toContainText("94.6%");
  const row = table.getByRole("row", { name: /vlm_fewshot/ });
  await expect(row).toContainText("99.6%");
  await expect(row).toContainText("279 of 280");
  await expect(row).toContainText("34 of 282");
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

test("a technical term is explained with the keyboard, the mouse and a tap", async ({ page }) => {
  await page.goto("/");
  const help = page.getByRole("banner").getByRole("button", { name: "What is: VLM" });
  const text = page.getByRole("dialog", { name: "VLM" });
  // A screen reader has the explanation without opening it.
  await expect(help).toHaveAccessibleDescription(/^Vision-language model: an AI that looks/);

  await page.getByRole("banner").getByRole("link").first().focus();
  for (let i = 0; i < 4 && !(await text.isVisible()); i++) await page.keyboard.press("Tab");
  await expect(help).toBeFocused();
  await expect(text).toBeVisible();
  expect(await violations(page)).toEqual([]);
  await page.keyboard.press("Escape");
  await expect(text).toHaveCount(0);
  await expect(help).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(text).toBeVisible();
  await page.keyboard.press("Enter");
  await expect(text).toHaveCount(0);

  await help.hover();
  await expect(text).toBeVisible();
  await text.hover(); // it stays while it is being read
  await page.waitForTimeout(300);
  await expect(text).toBeVisible();
  await page.mouse.move(400, 700);
  await expect(text).toHaveCount(0);
});

test.describe("on a touch screen", () => {
  test.use({ hasTouch: true, viewport: { width: 390, height: 844 } });

  test("a tap opens the explanation and another one closes it", async ({ page }) => {
    await page.goto("/");
    const help = page.getByRole("banner").getByRole("button", { name: "What is: VLM" });
    const text = page.getByRole("dialog", { name: "VLM" });
    await help.tap();
    await expect(text).toBeVisible();
    await help.tap();
    await expect(text).toHaveCount(0);
    await help.tap();
    await page.getByRole("heading", { level: 1 }).tap();
    await expect(text).toHaveCount(0);
  });

  test("the verdict comes before the photo", async ({ page }) => {
    await page.goto("/");
    const card = page.getByRole("region", { name: "Stored result from the evaluation" });
    const photo = page.getByRole("img", { name: /^Board .*, line PCB1$/ });
    expect((await card.boundingBox())!.y).toBeLessThan((await photo.boundingBox())!.y);
  });
});

test("the queue says what the problem is, not only its category", async ({ page }) => {
  await page.goto("/operations");
  const cards = page.getByRole("tabpanel").getByRole("link");
  const pending = inspections.filter((i) => i.review_status === "pending");
  await expect(cards).toHaveCount(pending.length);
  for (const i of pending) {
    await expect(cards.filter({ hasText: i.description! })).toHaveCount(1);
  }
  await page.getByRole("button", { name: "Español" }).click();
  for (const i of pending) {
    await expect(cards.filter({ hasText: i.report_es.description! })).toHaveCount(1);
  }
  await page.getByRole("button", { name: "Ver el original" }).click();
  await expect(cards.filter({ hasText: pending[0]!.description! })).toHaveCount(1);
});

test("a title in the queue takes two lines at most, and the board shows it whole", async ({
  page,
}) => {
  await page.goto("/operations");
  const cards = page.getByRole("tabpanel").getByRole("link");
  await expect(cards).toHaveCount(9);
  const lines = await cards
    .locator("span[lang=en]")
    .evaluateAll((all) =>
      all.map((e) => Math.round(e.clientHeight / parseFloat(getComputedStyle(e).lineHeight))),
    );
  expect(Math.max(...lines)).toBe(2);
  const longest = inspections
    .filter((i) => i.review_status === "pending")
    .sort((x, y) => y.description!.length - x.description!.length)[0]!.description!;
  await cards.filter({ hasText: longest }).click();
  const whole = page.locator("p > span[lang=en]").filter({ hasText: longest });
  await expect(whole).toBeVisible();
  expect(await whole.evaluate((e) => getComputedStyle(e).webkitLineClamp)).toBe("none");
});

test("the headline result links to how it was measured", async ({ page }) => {
  await page.goto("/");
  await page
    .getByRole("link", { name: "Caught 279 of 280 defects in a 562-board evaluation" })
    .click();
  await expect(page).toHaveURL(/\/evaluation$/);
});
