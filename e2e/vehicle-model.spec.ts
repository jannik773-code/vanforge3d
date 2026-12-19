import { expect, test, type Page } from "@playwright/test";

// Vehicle reference model: loading, scale check, component groups, doors, variants, collision model.
type ModelInfo = { variant: string; meshes: number; visibleMeshes: number; doors: Record<string, { visible: boolean; x: number; y: number; yawDeg: number }>; hidden: string[] };
const info = (page: Page) => page.evaluate(() => (window as unknown as { __vanforgeVehicleModel?: () => ModelInfo }).__vanforgeVehicleModel?.() ?? null);
/** Waits until the model with the given number of meshes is mounted (the status turns ready one frame earlier) */
const mounted = async (page: Page, meshes: number) => expect.poll(async () => (await info(page))?.meshes ?? 0, { timeout: 30_000 }).toBe(meshes);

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
  await page.getByTestId("tab-vehicle").click();
  await expect(page.getByTestId("vehicle-model-status")).toContainText("Planung:", { timeout: 30_000 });
});

test("V1: reference model loads with correct scale; rear view, cutaway and installation space", async ({ page }) => {
  test.setTimeout(180_000);
  await mounted(page, 370);
  expect((await info(page))!.variant).toBe("browser");
  await expect(page.getByTestId("vehicle-model-status")).toContainText("268.320 Dreiecke");

  // Scale check via the model datums: 1,229 mm between the arches, 2,167 mm floor length
  await page.getByTestId("show-datums").check();
  await expect(page.getByTestId("datum-DATUM_WHEEL_CLEAR_LEFT")).toContainText("Modell 1.229 mm · Nennmaß 1.229 mm");
  await expect(page.getByTestId("datum-DATUM_REAR_FLOOR_CENTER")).toContainText("Modell 2.167 mm · Nennmaß 2.167 mm");
  await page.getByTestId("show-datums").uncheck();

  // Rear view with both rear doors open
  await page.getByTestId("rear-door-toggle").click();
  await page.getByTestId("tb-view").selectOption("rear");
  await page.waitForTimeout(2200);
  await page.screenshot({ path: "docs/images/vehicle-model-rear.png" });

  // Cutaway: right inner wall and sliding door hidden, floor and wheel arches stay
  await page.getByTestId("model-toggle-wallRight").click();
  await page.getByTestId("model-toggle-doorSlide").click();
  await page.getByTestId("tb-view").selectOption("right");
  await page.waitForTimeout(1200);
  const cut = (await info(page))!;
  expect(cut.doors.DOOR_SLIDE_RIGHT!.visible).toBe(false);
  expect(cut.hidden.some((n) => /^Right_rear_sculpted/.test(n))).toBe(true);
  expect(cut.hidden.some((n) => /CargoFloor|wheelhouse/.test(n))).toBe(false);
  await page.screenshot({ path: "docs/images/vehicle-model-cutaway.png" });

  // Installation space at 800 mm in the top view
  await page.getByTestId("space-slice").selectOption("800");
  await page.getByTestId("tb-view").selectOption("top");
  await expect(page.getByTestId("space-slice-label")).toContainText("Höhe 800 mm: engste Stelle");
  await expect(page.getByTestId("width-table")).toContainText("800");
  await page.waitForTimeout(800);
  await page.screenshot({ path: "docs/images/vehicle-model-space-800.png" });
});

test("V2: every component group hides on its own; doors follow the modelled clips", async ({ page }) => {
  test.setTimeout(120_000);
  await mounted(page, 370);
  const all = (await info(page))!.visibleMeshes;
  for (const key of ["roof", "wallLeft", "wallRight", "rear", "doorSlide", "doorRearLeft", "doorRearRight", "cab", "wiring"]) {
    const t = page.getByTestId(`model-toggle-${key}`);
    const wasOn = await t.evaluate((e) => e.classList.contains("active"));
    await t.click();
    await page.waitForTimeout(150);
    const now = (await info(page))!.visibleMeshes;
    if (wasOn) expect(now, key).toBeLessThan(all);
    await t.click();
    await page.waitForTimeout(150);
  }
  // Hiding a door hides the parent with all children
  await page.getByTestId("model-toggle-doorRearLeft").click();
  expect((await info(page))!.doors.DOOR_REAR_LEFT!.visible).toBe(false);
  await page.getByTestId("model-toggle-doorRearLeft").click();
  expect((await info(page))!.doors.DOOR_REAR_LEFT!.visible).toBe(true);

  const closed = (await info(page))!.doors;
  await page.getByTestId("door-rearLeft").fill("100");
  await page.getByTestId("door-slide").fill("100");
  await page.waitForTimeout(2200);
  const open = (await info(page))!.doors;
  expect(Math.abs(open.DOOR_REAR_LEFT!.yawDeg - closed.DOOR_REAR_LEFT!.yawDeg)).toBeGreaterThan(90);
  expect(open.DOOR_REAR_RIGHT!.yawDeg).toBe(closed.DOOR_REAR_RIGHT!.yawDeg);
  expect(closed.DOOR_SLIDE_RIGHT!.y - open.DOOR_SLIDE_RIGHT!.y).toBeGreaterThan(700); // slides rearward
  // The toolbar buttons follow the sliders
  await expect(page.getByTestId("slide-door-toggle")).toHaveText("Schiebetür schließen");
  await page.getByTestId("slide-door-toggle").click();
  await page.waitForTimeout(2200);
  expect((await info(page))!.doors.DOOR_SLIDE_RIGHT!.y).toBe(closed.DOOR_SLIDE_RIGHT!.y);
});

test("V3: detailed model as quality option replaces the planning model", async ({ page }) => {
  test.setTimeout(180_000);
  await page.getByTestId("vehicle-model-select").selectOption("detailed");
  await expect(page.getByTestId("vehicle-model-status")).toContainText("Detail:", { timeout: 60_000 });
  await mounted(page, 559);
  await page.getByTestId("body-transparency").fill("0");
  await page.getByTestId("tb-view").selectOption("persp");
  await page.waitForTimeout(2500);
  await page.screenshot({ path: "docs/images/vehicle-model-detailed.png" });
  await page.getByTestId("vehicle-model-select").selectOption("browser");
  await expect(page.getByTestId("vehicle-model-status")).toContainText("Planung:", { timeout: 30_000 });
  await mounted(page, 370);
  // The previous procedural vehicle stays available
  await page.getByTestId("vehicle-model-select").selectOption("simple");
  await expect(page.getByTestId("vehicle-model-status")).toContainText("Vereinfachtes Fahrzeug");
  await expect.poll(() => info(page)).toBeNull();
});

test("V4: closed rear doors stop the rear kitchen pull-outs; collision model survives a reload", async ({ page }) => {
  test.setTimeout(180_000);
  page.on("dialog", (d) => d.accept());
  await page.getByTestId("tab-library").click();
  await page.getByTestId("lib-preset-klappsofa").click();
  await expect(page.getByTestId("project-notes")).toContainText("KONZEPT");
  // Presets were planned against the nominal boxes: no conflicts, but the kitchen drawers need open doors
  await expect(page.getByTestId("status-errors")).toHaveText("0 Konflikte");
  await expect(page.getByTestId("properties")).toContainText("geht nur bei geöffneten Hecktüren ganz auf");
  await page.getByTestId("rear-door-toggle").click();
  await expect(page.getByTestId("properties")).not.toContainText("geht nur bei geöffneten Hecktüren ganz auf");
  await page.getByTestId("rear-door-toggle").click();

  // Switching to the contour model reports the estimated body (more conflicts), switching back restores
  await page.getByTestId("tab-vehicle").click();
  await expect(page.getByTestId("body-model-select")).toHaveValue("nominal");
  await page.getByTestId("body-model-select").selectOption("contour");
  await expect(page.getByTestId("status-errors")).not.toHaveText("0 Konflikte");
  await page.waitForTimeout(1500); // autosave
  await page.reload();
  await page.getByTestId("tab-vehicle").click();
  await expect(page.getByTestId("body-model-select")).toHaveValue("contour");
  await page.getByTestId("body-model-select").selectOption("nominal");
  await expect(page.getByTestId("status-errors")).toHaveText("0 Konflikte");
});
