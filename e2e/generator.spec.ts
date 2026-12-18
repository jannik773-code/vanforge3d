import { expect, test } from "@playwright/test";

// Build generator: requirements in, three rated concepts out, one applied as an editable project.
test.beforeEach(async ({ page }) => {
  page.on("pageerror", (e) => {
    throw e;
  });
  await page.goto("/");
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await expect(page.getByTestId("viewport").locator("canvas")).toBeVisible();
  page.on("dialog", (d) => d.accept());
});

test("GEN1: three concepts with different bed systems, checks, apply", async ({ page }) => {
  test.setTimeout(180_000);
  await page.getByTestId("tb-generator").click();
  await expect(page.getByTestId("gen-form")).toBeVisible();
  await page.getByTestId("gen-run").click();
  const cards = page.locator("[data-testid^=gen-concept-]");
  await expect(cards).toHaveCount(3, { timeout: 60_000 });
  // geometry checks ran for every concept and passed
  for (const id of ["collision", "motion", "doors"]) await expect(page.locator(`[data-testid=gen-check-${id}][data-state=ok]`)).toHaveCount(3);
  await page.screenshot({ path: "docs/images/generator.png" });

  // new layouts composed from the workbench furniture are among the concepts
  await expect(page.locator("[data-testid^=gen-concept-komp-]").first()).toBeVisible();

  // hard requirement: no holes in the body leaves the boxes and the composed "mobile" layouts
  await page.getByTestId("gen-holes").uncheck();
  await page.getByTestId("gen-run").click();
  await expect(cards).toHaveCount(3);
  await expect(page.locator("[data-testid^=gen-concept-komp-][data-testid*=mobil]").first()).toBeVisible();

  // requirements survive a reload
  await page.reload();
  await expect(page.getByTestId("viewport").locator("canvas")).toBeVisible();
  await page.getByTestId("tb-generator").click();
  await expect(page.getByTestId("gen-holes")).not.toBeChecked();
  await page.getByTestId("gen-holes").check();
  await page.getByTestId("gen-bed-system").selectOption("raised");
  await page.getByTestId("gen-run").click();
  await expect(cards.first()).toHaveAttribute("data-testid", "gen-concept-hochbett");
  await page.getByTestId("gen-apply-hochbett").click();
  await expect(page.getByTestId("gen-form")).toHaveCount(0);
  await expect(page.getByTestId("project-notes")).toContainText("KONZEPT");

  // a composed layout loads as an editable project with workbench furniture
  await page.getByTestId("tb-generator").click();
  await page.getByTestId("gen-bed-system").selectOption("pullout");
  await page.getByTestId("gen-run").click();
  await expect(cards.first()).toHaveAttribute("data-testid", /gen-concept-komp-kamm/);
  await page.locator("[data-testid^=gen-apply-komp-kamm]").first().click();
  await expect(page.getByTestId("gen-form")).toHaveCount(0);
  await expect(page.getByTestId("project-notes")).toContainText("Werkbank");
});
