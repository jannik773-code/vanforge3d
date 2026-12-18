import { expect, test } from "@playwright/test";

test.beforeEach(async ({ page }) => {
  page.on("pageerror", (e) => {
    throw e;
  });
  await page.goto("/");
  await page.evaluate(() => {
    localStorage.clear();
    localStorage.setItem("vanforge.libraryOpen", JSON.stringify(["presets"]));
  });
  await page.reload();
  await expect(page.getByTestId("viewport").locator("canvas")).toBeVisible();
});

test("PE: edit a preset description, delete and restore a preset; both survive a reload", async ({ page }) => {
  test.setTimeout(120_000); // two starts with software rendering
  const item = page.getByTestId("lib-preset-klappsofa");
  await page.getByTestId("lib-preset-edit-klappsofa").click();
  await page.getByTestId("preset-edit-short").fill("Unser Favorit für Juli");
  await page.getByTestId("preset-edit-save").click();
  await expect(item).toContainText("Unser Favorit für Juli");

  page.once("dialog", (d) => d.accept()); // native confirm outside an embedded frame
  await page.getByTestId("lib-preset-delete-boxen").click();
  await expect(page.getByTestId("lib-preset-boxen")).toHaveCount(0);
  await expect(page.getByTestId("lib-head-presets")).toContainText("17");

  await page.reload();
  await expect(item).toContainText("Unser Favorit für Juli");
  await expect(page.getByTestId("lib-preset-boxen")).toHaveCount(0);

  await page.getByTestId("lib-preset-restore").click();
  await expect(page.getByTestId("lib-preset-boxen")).toBeVisible();

  await page.getByTestId("lib-preset-edit-klappsofa").click();
  await page.getByTestId("preset-edit-reset").click();
  await expect(item).not.toContainText("Unser Favorit");
});
