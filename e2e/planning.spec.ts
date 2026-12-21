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
    localStorage.setItem("vanforge.libraryOpen", JSON.stringify(["presets"]));
  });
  await page.reload();
  await expect(page.getByTestId("viewport").locator("canvas")).toBeVisible();
  page.on("dialog", (d) => d.accept());
  await page.getByTestId("tab-library").click();
  await page.getByTestId("lib-preset-klappsofa").click();
  await expect(page.getByTestId("project-notes")).toContainText("KONZEPT");
});

test("PL1: live weight, power, cut list, registration, build instructions", async ({ page }) => {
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
  await page.screenshot({ path: "docs/images/planning-weight.png" });
  await page.getByTestId("w-axle-front").fill("1250");
  await page.getByTestId("w-axle-front").press("Enter");
  await expect(page.locator(".meter").first()).toContainText("1250 kg");

  await page.getByTestId("plan-tab-power").click();
  await expect(page.getByTestId("power-autonomy")).toContainText("Tage");
  await expect(page.getByTestId("season-table")).toContainText("Wh");
  await page.screenshot({ path: "docs/images/planning-power.png" });
  await page.getByTestId("el-view-cables").click();
  await expect(page.getByTestId("cable-table")).toContainText("mm²");

  await page.getByTestId("plan-tab-cut").click();
  await expect(page.getByTestId("cut-sheets")).toContainText("Pappelsperrholz");
  await page.screenshot({ path: "docs/images/planning-cutlist.png" });
  const dlCut = page.waitForEvent("download");
  await page.getByTestId("cut-pdf").click();
  const cutPdf = await (await dlCut).path();
  expect(readFileSync(cutPdf!).subarray(0, 5).toString()).toBe("%PDF-");

  await page.getByTestId("plan-tab-registration").click();
  await expect(page.getByTestId("reg-bed")).toHaveClass(/reg-ok/);
  await expect(page.getByTestId("reg-cooking")).toHaveClass(/reg-ok/);
  await page.getByTestId("reg-fixed").getByRole("checkbox").check();
  await expect(page.getByTestId("reg-fixed")).toHaveClass(/reg-ok/);
  await page.screenshot({ path: "docs/images/planning-registration.png" });

  await page.getByTestId("plan-tab-instructions").click();
  await page.getByTestId("steps").locator(".step-head").nth(5).click();
  await page.screenshot({ path: "docs/images/planning-instructions.png" });
  const dl = page.waitForEvent("download");
  await page.getByTestId("instr-pdf").click();
  const pdf = await (await dl).path();
  const bytes = readFileSync(pdf!);
  expect(bytes.subarray(0, 5).toString()).toBe("%PDF-");
  expect(bytes.length).toBeGreaterThan(20_000);
});

test("PL2: share link opens the same build", async ({ page, context }) => {
  test.setTimeout(120_000);
  await page.getByTestId("tb-share").click();
  const url = page.getByTestId("share-url");
  await expect(url).toHaveValue(/#vf-/);
  await page.screenshot({ path: "docs/images/planning-share.png" });
  const link = await url.inputValue();
  const frag = link.slice(link.indexOf("#"));
  const nodes = await page.evaluate(() => document.querySelectorAll("[data-testid^=tree-]").length);
  const other = await context.newPage();
  await other.goto(`/${frag}`);
  await expect(other.getByTestId("shared-banner")).toContainText("Ausbau");
  await expect(other.getByTestId("weight-pill")).toContainText("kg frei");
  expect(await other.evaluate(() => document.querySelectorAll("[data-testid^=tree-]").length)).toBe(nodes);
  await other.screenshot({ path: "docs/images/planning-shared.png" });
});

test("PL5: cost planner (target vs actual) and weight manager", async ({ page }) => {
  test.setTimeout(180_000);
  await page.getByTestId("weight-pill").click();
  await expect(page.getByTestId("weight-manager")).toContainText("links");
  await page.getByTestId("weight-swap").first().click();
  await page.getByTestId("plan-tab-costs").click();
  await expect(page.getByTestId("cost-categories")).toContainText("Plattenmaterial");
  await page.getByTestId("cost-expenses-add").click();
  await page.getByTestId("cost-expenses").locator("input[inputmode], .field-input input").first().fill("250");
  await page.getByTestId("cost-expenses").locator("input[inputmode], .field-input input").first().press("Enter");
  await expect(page.getByTestId("cost-totals")).toContainText("250 €");
  await page.getByTestId("cost-lines-toggle").click();
  await expect(page.getByTestId("cost-lines")).toBeVisible();
  await page.screenshot({ path: "test-results/costs.png" });
});

test("PL6: project versions and weighted build comparison", async ({ page }) => {
  test.setTimeout(240_000);
  await page.getByTestId("tb-planning").click();
  await page.getByTestId("plan-tab-versions").click();
  await page.getByTestId("version-name").fill("Klappsofa");
  await page.getByTestId("version-save").click();
  await expect(page.getByTestId("version-list")).toContainText("Klappsofa");
  // Change the build: load another preset, then compare both
  await page.locator(".modal-head button").first().click();
  await page.getByTestId("tab-library").click();
  await page.getByTestId("lib-preset-festbett").click();
  await expect(page.getByTestId("project-notes")).toContainText("immer gebaut");
  await page.getByTestId("tb-planning").click();
  await page.getByTestId("plan-tab-versions").click();
  await page.getByTestId("compare-run").click();
  await expect(page.getByTestId("compare-total")).toHaveCount(2, { timeout: 120_000 });
  await expect(page.getByTestId("compare-table")).toContainText("Klappsofa");
  await page.getByTestId("cmp-weight-storage").fill("0");
  await page.screenshot({ path: "test-results/versions.png" });
  await page.getByTestId("version-restore").first().click();
  await expect(page.getByTestId("project-notes")).toContainText("Sofa quer");
});

test("PL7: step-by-step assembly, screws list, offcuts and PDF manual", async ({ page }) => {
  test.setTimeout(180_000);
  await page.getByTestId("tb-planning").click();
  await page.getByTestId("plan-tab-cut").click();
  await expect(page.getByTestId("sheet-offcut").first()).toBeAttached();
  await page.getByTestId("plan-tab-instructions").click();
  await expect(page.getByTestId("assembly-svg")).toBeVisible();
  await expect(page.getByTestId("assembly-stage")).toContainText("Explosionszeichnung");
  await page.getByTestId("assembly-next").click();
  await page.getByTestId("assembly-next").click();
  await expect(page.getByTestId("assembly-stage")).toContainText("Schritt 2");
  await page.waitForTimeout(1200);
  await page.screenshot({ path: "test-results/assembly.png" });
  await page.getByTestId("hardware-list").locator("summary").click();
  await expect(page.getByTestId("hardware-list")).toContainText("Vollauszug");
  const download = page.waitForEvent("download");
  await page.getByTestId("instr-pdf").click();
  const bytes = readFileSync((await (await download).path())!);
  expect(bytes.subarray(0, 5).toString()).toBe("%PDF-");
  expect(bytes.length).toBeGreaterThan(100_000);
});
