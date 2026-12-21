import { expect, test } from "@playwright/test";
import { readFileSync, writeFileSync } from "node:fs";

// Electrics: switch to a fixed installation, template, circuit diagram (select, override, move), export.
test("EL1: fixed installation with circuit diagram", async ({ page }) => {
  test.setTimeout(120_000);
  page.on("pageerror", (e) => {
    throw e;
  });
  await page.goto("/");
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await expect(page.getByTestId("viewport").locator("canvas")).toBeVisible();
  await page.getByTestId("weight-pill").click();
  await page.getByTestId("plan-tab-power").click();
  await page.getByTestId("el-kind-fixed").click();
  await expect(page.getByTestId("power-autonomy")).toContainText("Tage");
  await expect(page.getByTestId("charge-sources")).toContainText("Solar");
  await page.getByTestId("soc-chart").locator("svg").hover();
  await page.screenshot({ path: "docs/images/electrics-demand.png" });

  await page.getByTestId("el-view-system").click();
  await page.getByTestId("el-template-allround").click();
  await page.getByTestId("el-suggest").click();
  await expect(page.getByTestId("el-pick-inverter")).toHaveValue("victron-inverter-smart-12-2000");
  await page.getByTestId("el-place-all").click();
  await expect(page.getByTestId("el-device-battery")).toContainText("im Van");
  await expect(page.getByTestId("el-device-totals")).toContainText("61,4 kg");
  await expect(page.getByTestId("el-roof")).toContainText("24 kg");
  // A different choice no longer fits the van; adapting the plan brings it back
  await page.getByTestId("el-pick-inverter").selectOption("victron-multiplus-12-1600");
  await expect(page.getByTestId("el-device-inverter")).toContainText("weicht ab");
  await page.getByTestId("el-adopt-inverter").click();
  await expect(page.getByTestId("el-device-charger")).toContainText("im Van");
  await expect(page.getByTestId("el-pick-inverter")).toHaveValue("victron-inverter-smart-12-2000");
  await page.screenshot({ path: "docs/images/electrics-system.png" });

  await page.getByTestId("el-view-diagram").click();
  const svg = page.getByTestId("schematic");
  const symbol = (id: string) => svg.locator(`[data-sym="${id}"]`);
  await symbol("inverter").click();
  await expect(page.getByTestId("el-inspector")).toContainText("Wechselrichter");
  await page.screenshot({ path: "docs/images/electrics-diagram.png" });
  await page.getByTestId("area-inverter").selectOption("16");
  await expect(page.getByTestId("el-inspector")).toContainText("Brandgefahr");
  await page.getByTestId("area-inverter").selectOption("");
  await expect(page.getByTestId("el-inspector")).not.toContainText("Brandgefahr");

  const before = (await symbol("starter").boundingBox())!;
  await page.mouse.move(before.x + before.width / 2, before.y + before.height / 2);
  await page.mouse.down();
  await page.mouse.move(before.x + before.width / 2 + 120, before.y + before.height / 2, { steps: 5 });
  await page.mouse.up();
  const after = (await symbol("starter").boundingBox())!;
  expect(after.x).toBeGreaterThan(before.x + 60);
  await page.getByTestId("el-reset-layout").click();
  await expect.poll(async () => Math.round((await symbol("starter").boundingBox())!.x)).toBe(Math.round(before.x));

  const dl = page.waitForEvent("download");
  await page.getByTestId("el-pdf").click();
  const pdf = readFileSync((await (await dl).path())!);
  if (process.env.KEEP_PDF) writeFileSync(process.env.KEEP_PDF, pdf);
  expect(pdf.subarray(0, 5).toString()).toBe("%PDF-");
  expect(pdf.length).toBeGreaterThan(30_000);

  await page.getByTestId("el-view-cables").click();
  await expect(page.getByTestId("cable-table")).toContainText("mm²");
  await expect(page.getByTestId("el-parts")).toContainText("Hauptschalter");
  await page.screenshot({ path: "docs/images/electrics-cables.png" });
});
