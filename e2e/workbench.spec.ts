import { expect, test } from "@playwright/test";

// Workbench (furniture kit): exact parameters, dimensioned views, cut list, insert and edit again.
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

test("WB1: slatted bed in the workbench, width change regenerates slats, insert and edit", async ({ page }) => {
  test.setTimeout(120_000);
  await page.getByTestId("tb-workbench").click();
  await expect(page.getByTestId("workbench")).toBeVisible();
  await expect(page.getByTestId("wb-type-slatBed")).toHaveClass(/active-card/);
  for (const v of ["top", "side", "front"]) await expect(page.getByTestId(`wb-view-${v}`)).toBeVisible();

  const width = page.getByTestId("wb-p-width");
  await width.fill("1350");
  await width.press("Enter");
  await expect(page.getByTestId("wb-cutlist")).toContainText("1350");
  await expect(page.getByTestId("wb-m-travel")).toContainText("800");
  await page.getByTestId("wb-fit").click();
  await expect(page.getByTestId("wb-m-headroom")).toBeVisible();
  await page.screenshot({ path: "docs/images/workbench.png" });

  await page.getByTestId("wb-insert").click();
  await expect(page.getByTestId("workbench")).toHaveCount(0);
  await expect(page.getByTestId("furniture-summary")).toBeVisible();

  // back into the workbench: values are kept, the type is fixed
  await page.getByTestId("furniture-open-workbench").click();
  await expect(page.getByTestId("wb-type-storageBench")).toBeDisabled();
  await page.getByTestId("wb-p-slatThickness").fill("12");
  await page.getByTestId("wb-p-slatThickness").press("Enter");
  await expect(page.getByTestId("wb-m-deflPull")).toHaveClass(/warn/);
  await page.getByTestId("wb-insert").click();
  await expect(page.getByTestId("furniture-summary")).toContainText(/biegen sich/);
});

test("WB2: wheel-arch cabinet takes the arch from the vehicle", async ({ page }) => {
  await page.getByTestId("tb-workbench").click();
  await page.getByTestId("wb-type-wheelArchCabinet").click();
  await page.getByTestId("wb-fit").click();
  // The arch length now comes from the vehicle instead of the kit default (780 mm); whether the side panels need a
  // notch depends on the arch length of the chosen collision model, so it is not asserted here
  await expect(page.getByTestId("wb-p-archLength")).not.toHaveValue(/^780([.,]0)?$/);
  await expect(page.getByTestId("wb-cutlist")).toContainText(/Radkasten|wheel arch/);
  await page.getByTestId("wb-insert").click();
  await expect(page.getByTestId("furniture-summary")).toBeVisible();
});
