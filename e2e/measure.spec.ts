import { expect, test } from "@playwright/test";

test.beforeEach(async ({ page }) => {
  page.on("pageerror", (e) => {
    throw e;
  });
  await page.addInitScript(() => {
    if (!localStorage.getItem("vanforge.libraryOpen")) localStorage.setItem("vanforge.libraryOpen", JSON.stringify(["panels"]));
  });
  await page.goto("/");
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await expect(page.getByTestId("viewport").locator("canvas")).toBeVisible();
});

test("M1: Zollstock – two clicks draw a measuring line that stays until removed", async ({ page }, info) => {
  test.setTimeout(120_000);
  await page.getByTestId("lib-panel-18").click();
  await page.getByTestId("tb-view").selectOption("top");
  await page.waitForTimeout(800);
  const id = await page.evaluate(() => {
    const w = window as unknown as { __vanforgeNodes: () => { id: string }[] };
    return w.__vanforgeNodes()[0]!.id;
  });
  const c = await page.evaluate((nid) => (window as unknown as { __vanforgeScreenOf: (id: string) => { x: number; y: number } }).__vanforgeScreenOf(nid), id);

  await page.keyboard.press("m");
  await expect(page.getByTestId("measure-bar")).toBeVisible();
  await expect(page.getByTestId("measure-count")).toHaveText("0 Messlinien");

  // Hovering over the panel shows the snap marker; moving near a corner snaps to it
  await page.mouse.move(c.x - 5, c.y - 5);
  await page.mouse.move(c.x, c.y, { steps: 3 });
  await page.waitForTimeout(400);
  await page.mouse.click(c.x, c.y);
  // Second point on the right wheel arch (the contour wall shell is thinner than the old nominal wall box)
  await page.mouse.move(c.x + 120, c.y + 40, { steps: 5 });
  await expect(page.getByTestId("measure-live")).toBeVisible();
  await page.mouse.click(c.x + 120, c.y + 40);
  await expect(page.getByTestId("measure-count")).toHaveText("1 Messlinie");
  await expect(page.getByTestId("measure-label")).toHaveCount(1);
  await expect(page.getByTestId("measure-label")).toContainText("mm");
  await page.screenshot({ path: info.outputPath("zollstock-top.png") });

  // Shift locks the line to an axis
  await page.mouse.click(c.x - 120, c.y - 60);
  await page.keyboard.down("Shift");
  await page.mouse.move(c.x + 80, c.y - 90, { steps: 4 });
  await expect(page.getByTestId("measure-live")).toContainText("parallel");
  await page.mouse.click(c.x + 80, c.y - 90);
  await page.keyboard.up("Shift");
  await expect(page.getByTestId("measure-label")).toHaveCount(2);

  // Leaving the tool keeps the lines; removing works from the label and the bar
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("measure-bar")).toBeHidden();
  await expect(page.getByTestId("measure-label")).toHaveCount(2);
  await page.getByTestId("tb-measure").click();
  await page.getByTestId("measure-remove").first().click();
  await expect(page.getByTestId("measure-label")).toHaveCount(1);
  await page.getByTestId("measure-clear").click();
  await expect(page.getByTestId("measure-label")).toHaveCount(0);
});
