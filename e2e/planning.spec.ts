import { expect, test } from "@playwright/test";
import { readFileSync } from "node:fs";

// Planungsfunktionen: Gewicht/Achslast live, Strom, Zuschnitt, Zulassung, Bauanleitung (PDF), Teilen per Link.
test.beforeEach(async ({ page }) => {
  page.on("pageerror", (e) => {
    throw e;
  });
  await page.addInitScript(() => {
    const w = window as unknown as Record<string, unknown>;
    delete w.showSaveFilePicker;
    delete w.showOpenFilePicker;
  });
  await page.goto("/");
  await page.evaluate(() => {
    localStorage.clear();
    // Bibliothek: Kategorien sind standardmäßig zugeklappt – Presets für den Test aufklappen
    localStorage.setItem("vanforge.libraryOpen", JSON.stringify(["presets"]));
  });
  await page.reload();
  await expect(page.getByTestId("viewport").locator("canvas")).toBeVisible();
  page.on("dialog", (d) => d.accept());
  await page.getByTestId("tab-library").click();
  await page.getByTestId("lib-preset-klappsofa").click();
  await expect(page.getByTestId("project-notes")).toContainText("KONZEPT");
});

test("PL1: Gewicht live, Strom, Zuschnitt, Zulassung, Bauanleitung", async ({ page }) => {
  test.setTimeout(180_000);
  const pill = page.getByTestId("weight-pill");
  await expect(pill).toContainText("kg frei");
  const before = await pill.textContent();
  // Live: Bauteil einfügen ändert die Reserve sofort
  await page.getByTestId("tb-new-part").click();
  await page.getByTestId("np-product-dometic-cfx3-45").click();
  await page.getByTestId("np-create").click();
  await expect(pill).not.toHaveText(before!);
  await page.keyboard.press("Control+z");
  await expect(pill).toHaveText(before!);

  await pill.click();
  await expect(page.getByTestId("weight-remaining")).toContainText("kg");
  await expect(page.locator(".meter").first()).toContainText("/ 1200 kg");
  await expect(page.locator(".meter").nth(1)).toContainText("/ 1400 kg");
  await page.screenshot({ path: "docs/screenshot-planung-gewicht.png" });
  await page.getByTestId("w-axle-front").fill("1250");
  await page.getByTestId("w-axle-front").press("Enter");
  await expect(page.locator(".meter").first()).toContainText("1250 kg");

  await page.getByTestId("plan-tab-power").click();
  await expect(page.getByTestId("power-autonomy")).toContainText("Tage");
  await expect(page.getByTestId("cable-table")).toContainText("mm²");
  await page.screenshot({ path: "docs/screenshot-planung-strom.png" });

  await page.getByTestId("plan-tab-cut").click();
  await expect(page.getByTestId("cut-sheets")).toContainText("Pappelsperrholz");
  await page.screenshot({ path: "docs/screenshot-planung-zuschnitt.png" });
  const dlCut = page.waitForEvent("download");
  await page.getByTestId("cut-pdf").click();
  const cutPdf = await (await dlCut).path();
  expect(readFileSync(cutPdf!).subarray(0, 5).toString()).toBe("%PDF-");

  await page.getByTestId("plan-tab-registration").click();
  await expect(page.getByTestId("reg-bed")).toHaveClass(/reg-ok/);
  await expect(page.getByTestId("reg-cooking")).toHaveClass(/reg-ok/);
  await page.getByTestId("reg-fixed").getByRole("checkbox").check();
  await expect(page.getByTestId("reg-fixed")).toHaveClass(/reg-ok/);
  await page.screenshot({ path: "docs/screenshot-planung-zulassung.png" });

  await page.getByTestId("plan-tab-instructions").click();
  await page.getByTestId("steps").locator(".step-head").nth(5).click();
  await page.screenshot({ path: "docs/screenshot-planung-bauanleitung.png" });
  const dl = page.waitForEvent("download");
  await page.getByTestId("instr-pdf").click();
  const pdf = await (await dl).path();
  const bytes = readFileSync(pdf!);
  expect(bytes.subarray(0, 5).toString()).toBe("%PDF-");
  expect(bytes.length).toBeGreaterThan(20_000);
});

test("PL2: Teilen per Link öffnet denselben Ausbau", async ({ page, context }) => {
  test.setTimeout(120_000);
  await page.getByTestId("tb-share").click();
  const url = page.getByTestId("share-url");
  await expect(url).toHaveValue(/#vf-/);
  await page.screenshot({ path: "docs/screenshot-planung-teilen.png" });
  const link = await url.inputValue();
  const frag = link.slice(link.indexOf("#"));
  const nodes = await page.evaluate(() => document.querySelectorAll("[data-testid^=tree-]").length);
  const other = await context.newPage();
  await other.goto(`/${frag}`);
  await expect(other.getByTestId("shared-banner")).toContainText("Ausbau");
  await expect(other.getByTestId("weight-pill")).toContainText("kg frei");
  expect(await other.evaluate(() => document.querySelectorAll("[data-testid^=tree-]").length)).toBe(nodes);
  await other.screenshot({ path: "docs/screenshot-planung-geteilt.png" });
});
