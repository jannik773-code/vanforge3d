import { expect, test } from "@playwright/test";

// Storage analysis and inventory: heat map, hints, packing the owner's gear into a preset.
test.beforeEach(async ({ page }) => {
  page.on("pageerror", (e) => {
    throw e;
  });
  await page.addInitScript(() => {
    if (!localStorage.getItem("vanforge.libraryOpen")) localStorage.setItem("vanforge.libraryOpen", JSON.stringify(["presets"]));
  });
  await page.goto("/");
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await expect(page.getByTestId("viewport").locator("canvas")).toBeVisible();
  page.on("dialog", (d) => d.accept());
});

test("ST1: storage panel with heat map, hints and inventory plan", async ({ page }) => {
  test.setTimeout(240_000);
  await page.getByTestId("tab-library").click();
  await page.getByTestId("lib-preset-festbett").click();
  await expect(page.getByTestId("project-notes")).toContainText("KONZEPT");

  await page.getByTestId("tb-storage").click();
  await expect(page.getByTestId("storage-panel")).toBeVisible();
  await expect(page.getByTestId("storage-compartments").locator("li").first()).toBeVisible({ timeout: 60_000 });
  await expect(page.getByTestId("storage-hints")).toContainText("nachts nicht erreichbar");
  // Heat map alone for the picture (items off)
  await page.getByTestId("storage-tab-inventory").click();
  await page.getByTestId("storage-items").uncheck();
  await page.getByTestId("storage-tab-analysis").click();
  await page.waitForTimeout(1500);
  await page.screenshot({ path: "docs/images/storage-heatmap.png" });

  // Night layout: the heat map follows the living mode
  await page.getByTestId("tb-mode-night").click();
  await expect(page.getByTestId("storage-heatmap").locator("..")).toContainText("Nachtmodus");
  await page.getByTestId("tb-mode-day").click();

  // Inventory: cooler, power station and canister are part of the model, the head torch stays reachable at night
  await page.getByTestId("storage-tab-inventory").click();
  await page.getByTestId("storage-items").check();
  await expect(page.getByTestId("inv-kuehlbox").getByTestId("inv-where")).toContainText("eingebaut");
  await expect(page.getByTestId("inv-nacht").getByTestId("inv-where")).not.toBeEmpty();
  await page.waitForTimeout(800);
  await page.screenshot({ path: "docs/images/storage-inventory.png" });

  // A new item that is far too big says why it fits nowhere; edits are undoable
  await page.getByTestId("inv-add").click();
  const added = page.locator("[data-testid^=inv-item-]").last();
  await expect(added).toBeVisible();
  await added.getByTestId("inv-w").fill("200");
  await expect(added).toContainText("Zu groß für jedes Fach");
  await page.keyboard.press("Escape");
  await page.getByTestId("tb-undo").click();
  await page.getByTestId("tb-undo").click();
  await expect(page.locator("[data-testid^=inv-item-]")).toHaveCount(0);

  // The panel state survives a reload
  await page.reload();
  await expect(page.getByTestId("storage-panel")).toBeVisible();
});
