import { expect, test, type Page } from "@playwright/test";
import { loadLayout } from "./helpers";

const FLAP = "Klappe Dachkantenschrank rechts 3";
type Hooks = { __vanforgeScreenOf: (id: string) => { x: number; y: number } | null; __vanforgeNodes: () => { id: string; name: string }[] };
const screenOf = (page: Page, name: string) =>
  page.evaluate((n) => {
    const w = window as unknown as Hooks;
    return w.__vanforgeScreenOf(w.__vanforgeNodes().find((k) => k.name === n)!.id)!;
  }, name);

test.use({ viewport: { width: 1280, height: 800 } });

test("overhead cabinet: flaps open upwards or downwards, a fixed front opens by its handle", async ({ page }) => {
  await page.goto("/");
  await page.waitForFunction(() => "__vanforgeNodes" in window);
  await loadLayout(page, "laengsstau");
  await page.getByTestId("tab-tree").click();
  // Look at the right wall from the left: that wall and the rear are hidden
  await page.getByTestId("tb-view").selectOption("left");
  for (const zone of ["Wand L", "Heck", "Türzonen"]) await page.getByRole("button", { name: zone, exact: true }).click();

  // Whole cabinet: both flaps at once
  await page.getByTestId(/^tree-Dachkantenschrank rechts/).click();
  const all = page.getByTestId("flap-section");
  await expect(all.getByTestId("flap-up")).toHaveAttribute("aria-pressed", "true");
  await page.waitForTimeout(700);
  await page.screenshot({ path: "test-results/flaps-closed.png" });
  await all.getByTestId("flaps-open").click();
  await expect(page.getByTestId("joint-slider").first()).not.toHaveValue("0");
  await page.waitForTimeout(700);
  await page.screenshot({ path: "test-results/flaps-up.png" });
  await all.getByTestId("flap-down").click();
  await expect(all.getByTestId("flap-down")).toHaveAttribute("aria-pressed", "true");
  await page.waitForTimeout(700);
  await page.screenshot({ path: "test-results/flaps-down.png" });
  await expect(page.getByTestId("joint-value").first()).toHaveValue("90");
  await all.getByTestId("flaps-close").click();
  await expect(page.getByTestId("joint-slider").first()).toHaveValue("0", { timeout: 5000 });

  // A fixed front, as in older projects: one click on the handle (at the top edge) makes it a flap that opens downwards
  await page.getByTestId(`tree-${FLAP}`).first().click();
  await page.locator("section.joint").getByTestId("flap-fixed").click();
  await expect(page.getByTestId("joint-slider")).toHaveCount(0);
  await page.waitForTimeout(500);
  const at = await screenOf(page, "Push-Lock Klappe rechts 3");
  await page.mouse.click(at.x, at.y);
  await page.getByTestId(`tree-${FLAP}`).first().click();
  await expect(page.locator("section.joint").getByTestId("flap-down")).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByTestId("joint-slider")).not.toHaveValue("0");
  await page.waitForTimeout(700);
  await page.screenshot({ path: "test-results/flap-handle.png" });
});
