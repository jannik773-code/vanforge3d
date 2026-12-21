import { expect, test } from "@playwright/test";

// Everyday test: day, night, cooking and dog scenarios with scale figures and checks.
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
  page.on("dialog", (d) => d.accept());
});

test("EVD1: scenarios switch mode, doors and kitchen; checks are listed", async ({ page }) => {
  test.setTimeout(240_000);
  await page.getByTestId("tab-library").click();
  await page.getByTestId("lib-preset-klappsofa").click();
  await expect(page.getByTestId("project-notes")).toContainText("KONZEPT");

  await page.getByTestId("tb-everyday").click();
  await expect(page.getByTestId("everyday-panel")).toBeVisible();
  await expect(page.getByTestId("everyday-check-seats")).toHaveAttribute("data-state", "ok");
  await expect(page.getByTestId("everyday-check-table")).toHaveAttribute("data-state", "ok");

  await page.getByTestId("everyday-tab-night").click();
  await expect(page.getByTestId("tb-mode-night")).toHaveClass(/active/);
  await expect(page.getByTestId("everyday-check-lieLength-1")).toHaveAttribute("data-state", "ok");
  await expect(page.getByTestId("everyday-check-sitUp")).toBeVisible();

  await page.getByTestId("everyday-tab-cooking").click();
  await expect(page.getByTestId("tb-mode-day")).toHaveClass(/active/);
  await expect(page.getByTestId("everyday-check-workHeight")).toHaveAttribute("data-state", "ok");
  await expect(page.getByTestId("rear-door-toggle")).toHaveClass(/active/);
  await page.waitForTimeout(1500);
  await page.screenshot({ path: "docs/images/everyday-cooking.png" });

  // the dog scenario appears once a dog travels along
  await expect(page.getByTestId("everyday-tab-dog")).toHaveCount(0);
  await page.locator(".ev-settings summary").click();
  await page.getByTestId("everyday-dog").check();
  await page.getByTestId("everyday-tab-dog").click();
  await expect(page.getByTestId("everyday-check-dogAir")).toBeVisible();

  // closing restores the doors
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("everyday-panel")).toHaveCount(0);
  await expect(page.getByTestId("rear-door-toggle")).not.toHaveClass(/active/);
});
