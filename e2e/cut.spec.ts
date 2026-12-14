import { expect, test } from "@playwright/test";

// Freier Zuschnitt: Wandverkleidung in die Blechfelder, Kontur bearbeiten, Armaflex ankleben + m²-Anzeige.
test.beforeEach(async ({ page }) => {
  page.on("pageerror", (e) => {
    throw e;
  });
  await page.goto("/");
  await page.evaluate(() => {
    localStorage.clear();
    localStorage.setItem("vanforge.libraryOpen", JSON.stringify(["cladding"]));
  });
  await page.reload();
  await expect(page.getByTestId("viewport").locator("canvas")).toBeVisible();
  await page.getByTestId("tab-library").click();
});

test("ZS1: Blechfelder verkleiden, Zuschnitt bearbeiten, Armaflex-Verbrauch", async ({ page }) => {
  test.setTimeout(180_000);
  await page.getByTestId("lib-clad-fields").click();
  // eine Feldplatte auswählen und den Editor öffnen
  await page.getByTestId("tab-tree").click();
  await page.getByTestId("tree-Wandfeld links 1").click();
  await expect(page.getByTestId("cut-desc")).toContainText("R 75");
  await page.getByTestId("cut-edit").click();
  await expect(page.getByTestId("cut-editor")).toBeVisible();
  await page.getByTestId("cut-tpl-notch").click();
  await page.getByTestId("cut-add-circle").click();
  await page.getByTestId("cut-apply").click();
  await expect(page.getByTestId("cut-desc")).toContainText("6 Ecken");
  await expect(page.getByTestId("cut-desc")).toContainText("1 Ausschnitt");
  await page.getByTestId("tab-library").click();
  // Armaflex 6 mm aufkleben -> Anzeige in m²
  await page.getByTestId("lib-arma-6").click();
  await expect(page.getByTestId("armaflex-pill")).toContainText("6 mm 0,15 m²");
  await page.getByTestId("glue-roof").click();
  await expect(page.getByTestId("armaflex-pill")).toContainText("0,15 m²");
});
