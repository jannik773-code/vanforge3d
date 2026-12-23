import { expect, test, type Page } from "@playwright/test";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { loadLayout, openLibrary, pickPart } from "./helpers";

// Ausgabepfade mit ASCII-Namen (Testtitel enthalten Umlaute, die Datei-Uploads stören können)
const asciiPath = (name: string) => join(mkdtempSync(join(tmpdir(), "vf-")), name);

async function setField(page: Page, testId: string, value: string) {
  const input = page.getByTestId(testId);
  await input.fill(value);
  await input.press("Enter");
}

test.beforeEach(async ({ page }) => {
  page.on("pageerror", (e) => {
    throw e;
  });
  // Datei-Dialoge des Browsers (File System Access API) lassen sich headless nicht bedienen:
  // Standardtests prüfen den Download-/Dateiauswahl-Weg; W1 prüft den Dialog-Weg mit nachgebauter API.
  await page.addInitScript(() => {
    const w = window as unknown as Record<string, unknown>;
    if (!w.__keepFsApi) {
      delete w.showSaveFilePicker;
      delete w.showOpenFilePicker;
    }
  });
  await page.goto("/");
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await expect(page.getByTestId("viewport").locator("canvas")).toBeVisible();
});

test("A: create a wooden panel, save, reopen – unchanged", async ({ page }, info) => {
  test.setTimeout(120_000); // zwei Starts mit Software-Rendering
  await pickPart(page, "panel-18", "panels");
  await setField(page, "size-x", "812,5");
  await setField(page, "size-y", "433");
  await setField(page, "pos-x", "-400,25");
  await setField(page, "pos-y", "120");
  await page.getByTestId("material").click();
  await page.getByTestId("mat-opt-poplar").click();
  await expect(page.getByTestId("size-x")).toHaveValue("812,5");
  const partNo = await page.getByTestId("part-no").textContent();

  const dl = page.waitForEvent("download");
  await page.getByTestId("tb-save").click();
  const file = await dl;
  const path = asciiPath("projekt.vanforge");
  await file.saveAs(path);
  const json = JSON.parse(readFileSync(path, "utf8"));
  expect(json.format).toBe("vanforge3d-project");

  // Neuer Start, Datei öffnen
  page.on("dialog", (d) => d.accept());
  await page.reload();
  const chooser = page.waitForEvent("filechooser");
  await page.getByTestId("tb-open").click();
  await (await chooser).setFiles(path);
  await page.getByTestId("tab-tree").click();
  await page.getByTestId("tree-Holzplatte 18 mm").click();
  await expect(page.getByTestId("size-x")).toHaveValue("812,5");
  await expect(page.getByTestId("size-y")).toHaveValue("433");
  await expect(page.getByTestId("size-z")).toHaveValue("18");
  await expect(page.getByTestId("pos-x")).toHaveValue("-400,25");
  await expect(page.getByTestId("material")).toHaveAttribute("data-value", "poplar");
  await expect(page.getByTestId("part-no")).toHaveText(partNo!);
});

test("C: cabinet with drawer – extension clamped, motion check, close", async ({ page }) => {
  await pickPart(page, "drawer1", "cabinets");
  await setField(page, "wiz-width", "500");
  await setField(page, "wiz-extension", "400");
  await page.getByTestId("wiz-create").click();
  // Schublade im Baum wählen
  await page.getByTestId("tab-tree").click();
  await page.getByTestId("tree-Schublade 1").click();
  await page.getByTestId("joint-open").click();
  await expect(page.getByTestId("joint-slider")).toHaveValue("400", { timeout: 5000 });
  // Über die Grenze hinaus wird nicht übernommen
  await setField(page, "joint-value", "450");
  await expect(page.getByTestId("joint-slider")).toHaveValue("400");
  await setField(page, "joint-value", "120");
  await expect(page.getByTestId("joint-slider")).toHaveValue("120");
  await expect(page.getByTestId("motion-result")).toContainText(/Bewegungsweg (frei|blockiert)/);
  await page.getByRole("button", { name: "Schließen" }).first().click();
  await expect(page.getByTestId("joint-slider")).toHaveValue("0", { timeout: 5000 });
});

test("C2: obstacle in the drawer path is detected", async ({ page }) => {
  await page.evaluate(() => (window as unknown as { __vanforgeLoadExample: () => void }).__vanforgeLoadExample());
  // Quader vor das Küchenmodul links setzen (Front zeigt nach +X bei x=-355)
  await pickPart(page, "solid", "objects");
  await setField(page, "pos-x", "-200");
  await setField(page, "pos-y", "1300");
  await expect(page.getByTestId("statusbar")).toContainText("Konflikte");
  await page.getByTestId("tab-tree").click();
  await page.getByTestId("tree-Küchenmodul links").click();
  await expect(page.getByTestId("properties")).toContainText("Bewegungsweg blockiert");
});

test("D: vehicle – calibration changes geometry and conflicts", async ({ page }) => {
  await pickPart(page, "panel-v", "panels");
  await setField(page, "pos-x", "-590");
  await setField(page, "pos-y", "700");
  await expect(page.getByTestId("status-errors")).toHaveText("0 Konflikte");
  await page.getByTestId("tab-vehicle").click();
  await expect(page.getByTestId("meas-cargo.widthBetweenArches")).toContainText("BESTÄTIGT");
  await setField(page, "meas-input-cargo.widthBetweenArches", "1150");
  await expect(page.getByTestId("meas-cargo.widthBetweenArches")).toContainText("GEMESSEN");
  await expect(page.getByTestId("status-errors")).not.toHaveText("0 Konflikte");
});

test("F: BOM updates and exports CSV", async ({ page }, info) => {
  await pickPart(page, "box", "cabinets");
  await page.getByTestId("wiz-create").click();
  await page.getByTestId("tb-bom").click();
  await expect(page.getByTestId("bom-table")).toContainText("Seitenwand links");
  await expect(page.getByTestId("bom-table")).toContainText("400");
  await page.keyboard.press("Escape");
  await setField(page, "cab-height", "520");
  await page.getByTestId("tb-bom").click();
  await expect(page.getByTestId("bom-table")).toContainText("520");
  const dl = page.waitForEvent("download");
  await page.getByTestId("bom-csv").click();
  const f = await dl;
  const p = info.outputPath("bom.csv");
  await f.saveAs(p);
  const csv = readFileSync(p, "utf8");
  expect(csv).toContain("Seitenwand links;520;400;15;Birke Multiplex;1");
});

test("G: offline – use, save, open without network", async ({ page, context }, info) => {
  const external: string[] = [];
  page.on("request", (r) => {
    if (!r.url().startsWith("http://localhost:4173") && !r.url().startsWith("data:") && !r.url().startsWith("blob:")) external.push(r.url());
  });
  await context.setOffline(true);
  await page.evaluate(() => (window as unknown as { __vanforgeLoadExample: () => void }).__vanforgeLoadExample());
  await page.getByTestId("tb-open-all").click();
  const dl = page.waitForEvent("download");
  await page.getByTestId("tb-save").click();
  const p = asciiPath("offline.vanforge");
  await (await dl).saveAs(p);
  page.on("dialog", (d) => d.accept());
  await page.getByRole("button", { name: "Neu", exact: true }).click();
  await page.getByTestId("tab-tree").click();
  await expect(page.getByTestId("tree-Küchenmodul links")).toHaveCount(0);
  const chooser = page.waitForEvent("filechooser");
  await page.getByTestId("tb-open").click();
  await (await chooser).setFiles(p);
  await expect(page.getByTestId("tree-Küchenmodul links")).toBeVisible();
  await expect(page.getByTestId("statusbar")).toContainText("offline.vanforge");
  expect(external).toEqual([]);
  await page.screenshot({ path: info.outputPath("offline.png") });
});

test("screenshot of the example project", async ({ page }) => {
  await page.evaluate(() => (window as unknown as { __vanforgeLoadExample: () => void }).__vanforgeLoadExample());
  await page.getByTestId("tab-tree").click();
  await page.getByTestId("tree-Küchenmodul links").click();
  await page.waitForTimeout(800);
  await page.screenshot({ path: "docs/images/example-project.png" });
  await page.getByTestId("tb-open-all").click();
  await page.waitForTimeout(1200);
  await page.screenshot({ path: "docs/images/drawers-open.png" });
});

test("C3: pull a drawer out with the mouse (limit is respected)", async ({ page }) => {
  await page.evaluate(() => (window as unknown as { __vanforgeLoadExample: () => void }).__vanforgeLoadExample());
  await page.waitForFunction(() => "__vanforgeNodes" in window);
  await page.waitForTimeout(500);
  const pos = await page.evaluate(() => {
    const w = window as unknown as {
      __vanforgeScreenOf: (id: string) => { x: number; y: number } | null;
      __vanforgeNodes: () => { id: string; name: string }[];
    };
    const g = w.__vanforgeNodes().find((n) => n.name === "Bettunterbau mit Heckauszug")!;
    const id = `${g.id}:drawer1:front`;
    return w.__vanforgeScreenOf(id);
  });
  expect(pos).toBeTruthy();
  await page.mouse.move(pos!.x, pos!.y);
  await page.mouse.down({ button: "right" });
  for (let i = 1; i <= 30; i++) await page.mouse.move(pos!.x, pos!.y + i * 25);
  await page.mouse.up({ button: "right" });
  // Nach dem Ziehen ist die Schublade ausgewählt; Wert > 0 und nie über der Grenze (600 mm)
  const v = Number(await page.getByTestId("joint-slider").first().inputValue());
  expect(v).toBeGreaterThan(50);
  expect(v).toBeLessThanOrEqual(600);
  await page.screenshot({ path: "docs/images/rear-slide-extended.png" });
});

test('N1: "+ New part" – insert a cool box with custom size and material', async ({ page }) => {
  await page.getByTestId("tb-new-part").click();
  await page.getByTestId("np-cat-cooling").click();
  await page.getByTestId("np-type-fridge").click();
  await setField(page, "np-x", "640");
  await setField(page, "np-y", "380");
  await setField(page, "np-z", "470");
  await page.getByTestId("np-material").click();
  await page.getByTestId("mat-opt-alu").click();
  await page.getByTestId("np-create").click();
  await expect(page.getByTestId("prop-name")).toHaveValue("Kühlbox");
  await expect(page.getByTestId("size-x")).toHaveValue("640");
  await expect(page.getByTestId("size-y")).toHaveValue("380");
  await expect(page.getByTestId("size-z")).toHaveValue("470");
  await expect(page.getByTestId("material")).toHaveAttribute("data-value", "alu");
});

test("N2: move furniture on the floor with the right mouse button (grid) and arrow keys", async ({ page }) => {
  await page.getByTestId("tb-new-part").click();
  await page.getByTestId("np-type-box").click();
  await page.getByTestId("np-create").click();
  await page.getByTestId("tb-view").selectOption("top");
  await page.waitForFunction(() => "__vanforgeNodes" in window);
  await page.waitForTimeout(600);
  const x0 = Number((await page.getByTestId("pos-x").inputValue()).replace(",", "."));
  const y0 = Number((await page.getByTestId("pos-y").inputValue()).replace(",", "."));
  const pos = await page.evaluate(() => {
    const w = window as unknown as { __vanforgeScreenOf: (id: string) => { x: number; y: number } | null; __vanforgeNodes: () => { id: string; name: string }[] };
    const n = w.__vanforgeNodes().find((k) => k.name === "Staubox / Kiste")!;
    return w.__vanforgeScreenOf(n.id);
  });
  expect(pos).toBeTruthy();
  // Linke Maustaste verschiebt NICHT (dreht nur die Kamera)
  await page.mouse.move(pos!.x, pos!.y);
  await page.mouse.down();
  for (let i = 1; i <= 15; i++) await page.mouse.move(pos!.x + i * 6, pos!.y + i * 2);
  await page.mouse.up();
  expect(Number((await page.getByTestId("pos-x").inputValue()).replace(",", "."))).toBe(x0);
  await page.getByTestId("tb-view").selectOption("persp");
  await page.getByTestId("tb-view").selectOption("top");
  await page.waitForTimeout(600);
  // Rechte Maustaste verschiebt
  await page.mouse.move(pos!.x, pos!.y);
  await page.mouse.down({ button: "right" });
  for (let i = 1; i <= 15; i++) await page.mouse.move(pos!.x + i * 6, pos!.y + i * 2);
  await page.mouse.up({ button: "right" });
  const x1 = Number((await page.getByTestId("pos-x").inputValue()).replace(",", "."));
  const y1 = Number((await page.getByTestId("pos-y").inputValue()).replace(",", "."));
  expect(Math.hypot(x1 - x0, y1 - y0)).toBeGreaterThan(20);
  // Fangraster 10 mm
  expect(Math.abs(x1 % 10)).toBeLessThan(1e-6);
  expect(Math.abs(y1 % 10)).toBeLessThan(1e-6);
  // Pfeiltasten: ein Rasterschritt, mit Umschalt ×10
  await page.keyboard.press("ArrowRight");
  await expect(page.getByTestId("pos-x")).toHaveValue(String(x1 + 10).replace(".", ","));
  await page.keyboard.press("Shift+ArrowUp");
  await expect(page.getByTestId("pos-y")).toHaveValue(String(y1 + 100).replace(".", ","));
});

test("N3: insert a purchased cool box (Dometic CFX3 35) with manufacturer size and source", async ({ page }) => {
  await page.getByTestId("tb-new-part").click();
  await page.getByTestId("np-cat-cooling").click();
  await page.getByTestId("np-product-dometic-cfx3-35").click();
  await page.getByTestId("np-create").click();
  await expect(page.getByTestId("prop-name")).toHaveValue("Dometic CFX3 35");
  await expect(page.getByTestId("size-x")).toHaveValue("694");
  await expect(page.getByTestId("size-y")).toHaveValue("398");
  await expect(page.getByTestId("size-z")).toHaveValue("407");
  await expect(page.getByTestId("product-info")).toContainText("16,9 kg");
  await expect(page.getByTestId("product-info")).toContainText("BESTÄTIGT");
});

async function canvasCenter(page: Page) {
  const box = (await page.getByTestId("viewport").locator("canvas").boundingBox())!;
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

test("S1: sketch – line with typed length, rectangle with size, convert to panel", async ({ page }) => {
  await page.getByTestId("tb-view").selectOption("top");
  await page.getByTestId("tb-sketch").click();
  await expect(page.getByTestId("sketch-palette")).toBeVisible();
  const c = await canvasCenter(page);
  // Linie: Startpunkt klicken, Richtung mit der Maus vorgeben, Länge tippen
  await page.mouse.click(c.x, c.y);
  await page.mouse.move(c.x + 200, c.y + 3);
  await page.keyboard.type("1200");
  await expect(page.getByTestId("sketch-typed")).toContainText("1200");
  await page.keyboard.press("Enter");
  await page.keyboard.press("Escape");
  await page.getByTestId("tab-tree").click();
  await expect(page.getByTestId("sketch-list")).toContainText("Linie 1");
  await expect(page.getByTestId("sketch-list")).toContainText("1200 mm");
  // Rechteck über Maßeingabe
  await page.getByTestId("sketch-tool-rect").click();
  await page.mouse.click(c.x - 150, c.y + 80);
  await page.mouse.move(c.x + 50, c.y + 200);
  await page.keyboard.type("600x400");
  await page.keyboard.press("Enter");
  await expect(page.getByTestId("sketch-list")).toContainText("600 × 400");
  await page.screenshot({ path: "docs/images/sketch.png" });
  await page.getByRole("button", { name: "Als Platte" }).click();
  await expect(page.getByTestId("size-x")).toHaveValue("600");
  await expect(page.getByTestId("size-y")).toHaveValue("400");
  // Freihand
  await page.getByTestId("sketch-tool-free").click();
  await page.mouse.move(c.x - 300, c.y + 260);
  await page.mouse.down();
  for (let i = 1; i <= 20; i++) await page.mouse.move(c.x - 300 + i * 12, c.y + 260 + Math.sin(i / 3) * 30);
  await page.mouse.up();
  await expect(page.getByTestId("sketch-list")).toContainText("Freihand 1");
  await page.getByTestId("sketch-done").click();
  await expect(page.getByTestId("sketch-palette")).toHaveCount(0);
});

test("S2: control the camera with WASD", async ({ page }) => {
  const canvas = page.getByTestId("viewport").locator("canvas");
  await page.waitForTimeout(500);
  const before = await canvas.screenshot();
  await page.mouse.click(5, 300); // Fokus weg von Eingabefeldern
  await page.keyboard.down("w");
  await page.waitForTimeout(700);
  await page.keyboard.up("w");
  await page.keyboard.down("d");
  await page.waitForTimeout(400);
  await page.keyboard.up("d");
  await page.waitForTimeout(300);
  const after = await canvas.screenshot();
  expect(Buffer.compare(before, after)).not.toBe(0);
});

test("S3: open/close sliding door and body transparency 0 % (closed car)", async ({ page }) => {
  await page.getByTestId("tb-view").selectOption("right");
  await page.getByTestId("body-transparency").fill("0");
  await expect(page.getByTestId("vehicle-controls")).toContainText("0 %");
  await page.waitForTimeout(400);
  await page.screenshot({ path: "docs/images/body-closed.png" });
  await page.getByTestId("slide-door-toggle").click();
  await expect(page.getByTestId("slide-door-toggle")).toHaveText("Schiebetür schließen");
  await page.waitForTimeout(1600);
  await page.screenshot({ path: "docs/images/sliding-door-open.png" });
  await page.getByTestId("tb-view").selectOption("persp");
  await page.waitForTimeout(400);
  await page.screenshot({ path: "docs/images/sliding-door-open-persp.png" });
  await page.getByTestId("slide-door-toggle").click();
  await expect(page.getByTestId("slide-door-toggle")).toHaveText("Schiebetür öffnen");
});

test("S4: open/close rear doors, hide door zones", async ({ page }) => {
  await page.getByTestId("tb-openings").click();
  await expect(page.getByTestId("tb-openings")).not.toHaveClass(/active/);
  await page.getByTestId("rear-door-toggle").click();
  await expect(page.getByTestId("rear-door-toggle")).toHaveText("Hecktüren schließen");
  await page.getByTestId("tb-view").selectOption("persp");
  await page.waitForTimeout(400);
  await page.waitForTimeout(1800);
  await page.getByTestId("body-transparency").fill("0");
  await page.waitForTimeout(300);
  await page.screenshot({ path: "docs/images/rear-doors-open.png" });
  await page.getByTestId("rear-door-toggle").click();
  await expect(page.getByTestId("rear-door-toggle")).toHaveText("Hecktüren öffnen");
});

test("K1: toggle collision check with K or the toolbar (persisted)", async ({ page }) => {
  // Zwei Schränke an derselben Stelle -> Konflikt
  await pickPart(page, "drawer1", "cabinets");
  await page.getByTestId("wiz-create").click();
  await pickPart(page, "drawer1", "cabinets");
  await page.getByTestId("wiz-create").click();
  await expect(page.getByTestId("status-errors")).not.toHaveText(/^0 Konflikte/);
  await page.locator("body").click({ position: { x: 5, y: 5 } }).catch(() => undefined);
  await page.keyboard.press("k");
  await expect(page.getByTestId("status-errors")).toHaveText(/Kollisionsprüfung aus/);
  await expect(page.getByTestId("collision-off")).toBeVisible();
  await expect(page.getByTestId("tb-collision")).toHaveText("Kollision aus");
  await page.screenshot({ path: "docs/images/collision-off.png" });
  await page.reload();
  await expect(page.getByTestId("tb-collision")).toHaveText("Kollision aus");
  await page.getByTestId("tb-collision").click();
  await expect(page.getByTestId("tb-collision")).toHaveText("Kollision an");
});

test('Z1: drawer editor – create double drawer, save as template, insert from "My drawers"', async ({ page }) => {
  test.setTimeout(150_000); // zwei Starts, Heckansicht mit Software-Rendering
  await page.getByTestId("tb-drawer").click();
  await page.getByTestId("dz-start-double").click();
  await setField(page, "dz-width", "1000");
  await page.getByTestId("dz-rows").fill("2");
  await page.getByTestId("dz-rows").press("Enter");
  await page.getByTestId("dz-ratios").fill("1:2");
  await page.getByTestId("dz-front-overlay").click();
  await page.getByTestId("dz-handle").selectOption("pushlock");
  await page.getByTestId("dz-slide").selectOption("heavy-duty");
  await expect(page.getByTestId("dz-derived")).toContainText("4 Schubladen");
  await page.screenshot({ path: "docs/images/drawer-editor.png" });
  await page.getByTestId("dz-save-template").click();
  await page.getByTestId("dz-insert").click();
  await expect(page.getByTestId("prop-name")).toHaveValue("Doppelauszug");
  await openLibrary(page, "mydrawers");
  await expect(page.getByTestId("lib-tpl-Doppelauszug")).toBeVisible();
  await page.keyboard.press("Escape");
  await page.getByTestId("rear-door-toggle").click();
  await page.getByTestId("tb-open-all").click();
  await page.getByTestId("tb-view").selectOption("rear");
  await page.waitForTimeout(2000);
  await page.screenshot({ path: "docs/images/drawer-inserted.png" });
  // Vorlage bleibt nach Neustart erhalten und lässt sich einfügen
  page.on("dialog", (d) => d.accept());
  await page.reload();
  await pickPart(page, "tpl-Doppelauszug", "mydrawers");
  await expect(page.getByTestId("prop-name")).toHaveValue("Doppelauszug");
  // Im Editor bearbeiten: 3 nebeneinander
  await page.getByTestId("cab-open-editor").click();
  await page.getByTestId("dz-cols-3").click();
  await page.getByTestId("dz-insert").click();
  await page.getByTestId("tab-tree").click();
  await expect(page.getByTestId("tree-Schublade 6")).toHaveCount(1);
});

test("R1: grid shown as millimetre paper", async ({ page }) => {
  await page.getByTestId("tb-view").selectOption("top");
  await page.waitForTimeout(600);
  await page.screenshot({ path: "docs/images/grid-top.png" });
  await page.getByTestId("tb-view").selectOption("persp");
  await page.waitForTimeout(600);
  await page.screenshot({ path: "docs/images/grid.png" });
});

const PRESET_GROUPS = {
  P1: ["klappsofa", "laengssofa", "rocknroll", "festbett", "boxen", "baenke"],
  P1b: ["querstau", "laengsstau", "baenkestau", "rollrost", "boxenstau", "dinette"],
};

for (const [key, ids] of Object.entries(PRESET_GROUPS)) test(`${key}: load build presets ${ids[0]}…${ids.at(-1)}, switch day/night, no conflicts`, async ({ page }) => {
  test.setTimeout(480_000); // six presets with software rendering
  page.on("dialog", (d) => d.accept());
  for (const id of ids) {
    await loadLayout(page, id);
    await expect(page.getByTestId("project-notes")).toContainText("KONZEPT");
    await expect(page.getByTestId("tb-mode-day")).toHaveClass(/active/);
    await page.getByTestId("tb-mode-night").click();
    await expect(page.getByTestId("tb-mode-night")).toHaveClass(/active/);
    await page.waitForTimeout(1200);
    await expect(page.locator("body")).toContainText("0 Konflikte");
    await page.getByTestId("tb-mode-day").click();
    await page.waitForTimeout(1200);
    await expect(page.locator("body")).toContainText("0 Konflikte");
  }
});

test("F1: open and close the pop-up window in a preset", async ({ page }) => {
  page.on("dialog", (d) => d.accept());
  await expect(page.getByTestId("windows-toggle")).toHaveCount(0);
  await loadLayout(page, "klappsofa");
  await expect(page.getByTestId("project-notes")).toContainText("KONZEPT");
  await page.getByTestId("windows-toggle").click();
  await expect(page.getByTestId("windows-toggle")).toHaveText("Fenster schließen");
  await page.waitForTimeout(1500);
  await page.getByTestId("windows-toggle").click();
  await expect(page.getByTestId("windows-toggle")).toHaveText("Fenster aufstellen");
  await expect(page.locator("body")).toContainText("0 Konflikte");
});

test("W1: browser – save via file dialog, saving again writes to the same file without dialog, open", async ({ page }) => {
  await page.addInitScript(() => {
    const w = window as unknown as Record<string, unknown>;
    w.__keepFsApi = true;
    const store: { text: string; writes: number; pickers: number } = { text: "", writes: 0, pickers: 0 };
    w.__fsStore = store;
    const handle = {
      name: "MeinVan.vanforge",
      async createWritable() {
        let buf = "";
        return { async write(d: string) { buf += d; }, async close() { store.text = buf; store.writes++; } };
      },
      async getFile() { return new File([store.text], "MeinVan.vanforge"); },
    };
    w.showSaveFilePicker = async () => {
      store.pickers++;
      return handle;
    };
    w.showOpenFilePicker = async () => [handle];
  });
  await page.reload();
  await pickPart(page, "panel-18", "panels");
  await page.getByTestId("tb-save").click();
  await expect(page.locator("body")).toContainText("Gespeichert: MeinVan.vanforge");
  await setField(page, "size-x", "777");
  await page.getByTestId("tb-save").click();
  await expect.poll(() => page.evaluate(() => (window as unknown as { __fsStore: { writes: number } }).__fsStore.writes)).toBe(2);
  // zweites Speichern ohne erneuten Dialog
  expect(await page.evaluate(() => (window as unknown as { __fsStore: { pickers: number } }).__fsStore.pickers)).toBe(1);
  const text = await page.evaluate(() => (window as unknown as { __fsStore: { text: string } }).__fsStore.text);
  expect(JSON.parse(text).format).toBe("vanforge3d-project");
  await page.getByTestId("tb-open").click();
  await expect(page.locator("body")).toContainText("Projekt geöffnet: MeinVan.vanforge");
  await page.getByTestId("tab-tree").click();
  await page.getByTestId("tree-Holzplatte 18 mm").click();
  await expect(page.getByTestId("size-x")).toHaveValue("777");
});

test("N4: Ctrl + right mouse moves furniture vertically (grid), switching during the drag", async ({ page }) => {
  await page.getByTestId("tb-new-part").click();
  await page.getByTestId("np-type-box").click();
  await page.getByTestId("np-create").click();
  await page.getByTestId("tb-view").selectOption("left");
  await page.waitForFunction(() => "__vanforgeNodes" in window);
  await page.waitForTimeout(600);
  const num = async (id: string) => Number((await page.getByTestId(id).inputValue()).replace(",", "."));
  const screenOfBox = () =>
    page.evaluate(() => {
      const w = window as unknown as { __vanforgeScreenOf: (id: string) => { x: number; y: number } | null; __vanforgeNodes: () => { id: string; name: string }[] };
      const n = w.__vanforgeNodes().find((k) => k.name === "Staubox / Kiste")!;
      return w.__vanforgeScreenOf(n.id);
    });
  const [x0, y0, z0] = [await num("pos-x"), await num("pos-y"), await num("pos-z")];
  const pos = await screenOfBox();
  expect(pos).toBeTruthy();
  await page.keyboard.down("Control");
  await page.mouse.move(pos!.x, pos!.y);
  await page.mouse.down({ button: "right" });
  for (let i = 1; i <= 15; i++) await page.mouse.move(pos!.x + i * 4, pos!.y - i * 6);
  await page.mouse.up({ button: "right" });
  await page.keyboard.up("Control");
  const [x1, y1, z1] = [await num("pos-x"), await num("pos-y"), await num("pos-z")];
  // nur die Höhe ändert sich, im 10-mm-Raster
  expect(z1 - z0).toBeGreaterThan(20);
  expect(x1).toBe(x0);
  expect(y1).toBe(y0);
  expect(Math.abs(z1 % 10)).toBeLessThan(1e-6);
  // Strg erst während des Ziehens drücken: erst waagerecht, dann senkrecht
  await page.waitForTimeout(300);
  const p2 = await screenOfBox();
  await page.mouse.move(p2!.x, p2!.y);
  await page.mouse.down({ button: "right" });
  for (let i = 1; i <= 10; i++) await page.mouse.move(p2!.x + i * 6, p2!.y);
  await page.keyboard.down("Control");
  for (let i = 1; i <= 10; i++) await page.mouse.move(p2!.x + 60, p2!.y - i * 6);
  await page.mouse.up({ button: "right" });
  await page.keyboard.up("Control");
  expect(Math.abs((await num("pos-x")) - x1)).toBeGreaterThan(20);
  expect((await num("pos-z")) - z1).toBeGreaterThan(20);
});

test("library: categories open as dropdowns, open category persisted, search lists hits directly", async ({ page }) => {
  await expect(page.getByTestId("lib-panel-18")).toHaveCount(0);
  await openLibrary(page, "panels");
  await expect(page.getByTestId("lib-panel-18")).toBeVisible();
  // only one dropdown at a time; Escape and a click elsewhere close it
  await openLibrary(page, "cabinets");
  await expect(page.getByTestId("lib-drawer1")).toBeVisible();
  await expect(page.getByTestId("lib-panel-18")).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("lib-drawer1")).toHaveCount(0);
  await expect(page.getByTestId("lib-head-cabinets")).toBeFocused();
  // keyboard: arrow key + Enter inserts and closes
  await page.keyboard.press("Enter");
  await page.keyboard.press("ArrowDown");
  await expect(page.getByTestId("lib-drawer1")).toBeFocused();
  await page.keyboard.press("Escape");
  // a category with sub-categories shows one dropdown each and stays open after a restart
  await openLibrary(page, "products-electrics");
  await openLibrary(page, "products-electrics-1");
  const menu = page.getByTestId("lib-menu-products-electrics-1");
  await expect(menu).toContainText("Ah");
  const box = (await menu.boundingBox())!;
  expect(box.y).toBeGreaterThanOrEqual(0);
  expect(box.y + box.height).toBeLessThanOrEqual(1080);
  await page.reload();
  await expect(page.getByTestId("lib-head-products-electrics-1")).toBeVisible();
  await page.getByTestId("lib-collapse-all").click();
  await expect(page.getByTestId("lib-head-products-electrics-1")).toHaveCount(0);
  await page.getByTestId("lib-search").fill("küche");
  await expect(page.getByTestId("lib-kitchen")).toBeVisible();
  await expect(page.getByTestId("lib-panel-18")).toHaveCount(0);
  await page.getByTestId("lib-search").fill("");
  await expect(page.getByTestId("lib-kitchen")).toHaveCount(0);
});

test("library: dragging a part out of a dropdown inserts it and closes the dropdown", async ({ page }) => {
  await openLibrary(page, "panels");
  await page.getByTestId("lib-panel-18").dragTo(page.getByTestId("viewport"));
  await expect(page.getByTestId("prop-name")).toBeVisible();
  await expect(page.getByTestId("lib-menu-panels")).toHaveCount(0);
});

test("library: no build presets; device categories lead to the new-part dialog in the same category", async ({ page }) => {
  await expect(page.getByTestId("lib-area-devices")).toBeVisible();
  await expect(page.getByTestId("lib-head-presets")).toHaveCount(0);
  await openLibrary(page, "products-electrics");
  await openLibrary(page, "products-electrics-0");
  await expect(page.getByTestId("lib-product-berger-beps-1200")).toContainText("Wh");
  await page.getByTestId("lib-custom-electrics").click();
  await expect(page.getByTestId("np-cat-electrics")).toHaveAttribute("aria-selected", "true");
  await page.getByTestId("np-type-battery").click();
  await page.getByTestId("np-create").click();
  await expect(page.getByTestId("prop-name")).toHaveValue("Bordbatterie");
  // the category only applies to that one opening
  await page.getByTestId("tb-new-part").click();
  await expect(page.getByTestId("np-cat-general")).toHaveAttribute("aria-selected", "true");
});

test("AI chat: Gemini side panel with key, model list, build context and streaming (API mocked)", async ({ page }) => {
  let sentBody = "";
  let sentKey = "";
  await page.route("https://generativelanguage.googleapis.com/v1beta/models?**", (route) =>
    route.fulfill({
      contentType: "application/json",
      headers: { "access-control-allow-origin": "*" },
      body: JSON.stringify({ models: [
        { name: "models/gemini-flash-latest", supportedGenerationMethods: ["generateContent"] },
        { name: "models/gemini-3.8-flash", supportedGenerationMethods: ["generateContent", "countTokens"] },
        { name: "models/gemini-embedding-001", supportedGenerationMethods: ["embedContent"] },
      ] }),
    }),
  );
  await page.route("https://generativelanguage.googleapis.com/v1beta/models/*:streamGenerateContent**", async (route) => {
    if (route.request().method() === "OPTIONS") return route.fulfill({ headers: { "access-control-allow-origin": "*", "access-control-allow-headers": "*" } });
    sentBody = route.request().postData() ?? "";
    sentKey = (await route.request().allHeaders())["x-goog-api-key"] ?? "";
    const chunk = (t: string) => `data: ${JSON.stringify({ candidates: [{ content: { role: "model", parts: [{ text: t }] } }] })}\r\n\r\n`;
    await route.fulfill({ contentType: "text/event-stream", headers: { "access-control-allow-origin": "*" }, body: chunk("Dein Ausbau sieht **gut** aus.\n\n") + chunk("- Punkt eins\n- Punkt zwei") });
  });
  await loadLayout(page, "klappsofa");
  await page.getByTestId("tb-chat").click();
  await expect(page.getByTestId("chat-panel")).toBeVisible();
  await expect(page.getByTestId("chat-settings-box")).toBeVisible();
  await page.getByTestId("chat-key").fill("AIza-test-key");
  await page.getByTestId("chat-key-save").click();
  await expect(page.getByTestId("chat-settings-box")).toHaveCount(0);
  await expect(page.locator("[data-testid=chat-model] option")).toHaveCount(0); // Einstellungen zu
  await page.getByTestId("chat-settings").click();
  await expect(page.locator("[data-testid=chat-model] option")).toHaveText(["gemini-flash-latest", "gemini-3.8-flash"]);
  await page.getByTestId("chat-settings").click();
  // Tasten im Chatfeld lösen keine App-Kürzel aus (J würde den Chat schließen)
  await page.getByTestId("chat-input").fill("");
  await page.getByTestId("chat-input").pressSequentially("Hallo j");
  await expect(page.getByTestId("chat-panel")).toBeVisible();
  await page.getByTestId("chat-input").press("Enter");
  await expect(page.getByTestId("chat-msg-model")).toContainText("Punkt zwei");
  await expect(page.getByTestId("chat-msg-model").locator("b")).toHaveText("gut");
  await expect(page.getByTestId("chat-msg-model").locator("li")).toHaveCount(2);
  expect(sentKey).toBe("AIza-test-key");
  const body = JSON.parse(sentBody) as { systemInstruction: { parts: { text: string }[] }; contents: { role: string; parts: { text: string }[] }[] };
  expect(body.systemInstruction.parts[0]!.text).toContain("Proace City");
  expect(body.contents.at(-1)!.parts[0]!.text).toBe("Hallo j");
  // Verlauf bleibt nach Neuladen erhalten, Chat-Leiste bleibt offen
  await page.reload();
  await expect(page.getByTestId("chat-msg-model")).toContainText("Punkt zwei");
  await page.keyboard.press("j");
  await expect(page.getByTestId("chat-panel")).toHaveCount(0);
});

test("P2: expanding a category loads nothing; a layout replaces the build only after confirmation, undo; reload keeps state and view", async ({ page }) => {
  test.setTimeout(120_000);
  await pickPart(page, "panel-v", "panels");
  await page.getByRole("button", { name: "Maße", exact: true }).click();
  await page.getByTestId("tab-tree").click();
  const rows = page.locator("[data-testid^='tree-']");
  const before = await rows.count();
  expect(before).toBeGreaterThan(0);
  // nur die Rubrik auf- und zuklappen: Projekt und Ansicht bleiben
  await page.getByTestId("tab-library").click();
  for (let i = 0; i < 4; i++) await page.getByTestId("lib-head-cabinets").click();
  await page.getByTestId("tab-tree").click();
  await expect(rows).toHaveCount(before);
  await expect(page.getByRole("button", { name: "Maße", exact: true })).not.toHaveClass(/active/);
  // Load a layout: decline the question → nothing happens
  page.once("dialog", (d) => d.dismiss());
  await loadLayout(page, "klappsofa");
  await page.getByTestId("tab-tree").click();
  await expect(rows).toHaveCount(before);
  // accept → layout loaded, dimensions stay off, Ctrl+Z restores the previous build
  page.once("dialog", (d) => d.accept());
  await loadLayout(page, "klappsofa");
  await expect(page.getByTestId("project-notes")).toContainText("KONZEPT");
  await expect(page.getByRole("button", { name: "Maße", exact: true })).not.toHaveClass(/active/);
  await page.keyboard.press("Control+z");
  await page.getByTestId("tab-tree").click();
  await expect(rows).toHaveCount(before);
  // Neuladen der Seite: letzter Stand und Ansicht kommen zurück
  await page.waitForTimeout(1500);
  await page.reload();
  await page.getByTestId("tab-tree").click();
  await expect(rows).toHaveCount(before, { timeout: 15_000 });
  await expect(page.getByRole("button", { name: "Maße", exact: true })).not.toHaveClass(/active/);
});

test("B1: floor board rests on battens with Armaflex (build tab), BOM shows cut pieces", async ({ page }) => {
  await page.getByTestId("tab-layers").click();
  // Bodenplatte allein einschalten: Unterkonstruktion wird automatisch ergänzt
  await page.getByTestId("layer-floorboard").locator("input[type=checkbox]").check();
  await expect(page.getByTestId("layer-subfloor").locator("input[type=checkbox]")).toBeChecked();
  await page.getByTestId("layer-edit-subfloor").click();
  await expect(page.getByTestId("battens-toggle-subfloor")).toBeChecked();
  await expect(page.getByTestId("usable")).toContainText("32 mm");
  // Achsabstand ändern
  await setField(page, "battens-spacing-subfloor", "300");
  await page.getByRole("button", { name: "Stückliste" }).click();
  await expect(page.getByTestId("bom-battens")).toContainText("20 × 40 mm");
  await expect(page.getByTestId("bom-battens")).toContainText("Armaflex");
});

test("B2: ceiling build-up brings battens, Armaflex and a curved board; layers can be added and deleted", async ({ page }) => {
  await page.getByTestId("tab-layers").click();
  await page.getByTestId("buildup-ceiling").selectOption("ceiling-battens");
  const zone = page.getByTestId("zone-ceiling");
  await expect(zone.locator(".layer-row")).toHaveCount(2);
  await expect(zone).toContainText("24 mm Aufbau");
  await expect(page.getByTestId("usable")).toContainText("Lichte Höhe (Dachrand)");
  await page.getByTestId("layer-add-ceiling").click();
  await expect(zone.locator(".layer-row")).toHaveCount(3);
  await page.getByRole("button", { name: "Schicht löschen" }).click();
  await expect(zone.locator(".layer-row")).toHaveCount(2);
  await page.getByRole("button", { name: "Stückliste" }).click();
  await expect(page.getByTestId("bom-battens")).toContainText("20 × 40 mm");
});

test("D2: other vehicle type – sizes, own name, remembered for new projects", async ({ page }) => {
  await page.getByTestId("tab-vehicle").click();
  await page.getByTestId("vehicle-type").selectOption("custom-van");
  await page.getByTestId("variant").selectOption("large");
  await page.getByTestId("vehicle-name").fill("Unser Bus");
  await expect(page.locator(".veh-head")).toContainText("Unser Bus");
  await page.getByTestId("my-vehicle-save").click();
  await expect(page.getByTestId("my-vehicle-forget")).toBeVisible();
  await expect(page.getByTestId("status-errors")).toHaveText("0 Konflikte");
  await page.getByTestId("tab-layers").click();
  await page.getByTestId("buildup-ceiling").selectOption("ceiling-battens");
  await expect(page.getByTestId("status-errors")).toHaveText("0 Konflikte");
});

test("BF: screws/rivets – pick type, click on panel, row, BOM", async ({ page }) => {
  // Platte in die Mitte, Kamera darauf
  await pickPart(page, "panel-18", "panels");
  await page.keyboard.press("g");
  await page.waitForTimeout(800);
  await pickPart(page, "fastener-spax-4x30", "fasteners", "fasteners-0");
  await expect(page.getByTestId("fastener-bar")).toBeVisible();
  const at = await page.evaluate(() => {
    const id = (window as unknown as { __vanforgeNodes: () => { id: string; name: string }[] }).__vanforgeNodes()[0]!.id;
    return (window as unknown as { __vanforgeScreenOf: (id: string) => { x: number; y: number } }).__vanforgeScreenOf(id);
  });
  await page.mouse.click(at.x, at.y);
  await expect(page.getByTestId("fastener-editor")).toBeVisible();
  await expect(page.getByTestId("prop-name")).toHaveValue("Spanplattenschraube 4 × 30");
  // Werkzeug beenden, Reihe aus 5 Schrauben
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("fastener-bar")).toHaveCount(0);
  await setField(page, "row-count", "5");
  await setField(page, "row-spacing", "50");
  await page.getByTestId("row-u").click();
  // Typ tauschen
  await page.getByTestId("fastener-select").selectOption("spax-4x35");
  await page.getByTestId("tb-bom").click();
  await expect(page.getByTestId("bom-fasteners")).toContainText("Spanplattenschraube 4 × 30");
  await expect(page.getByTestId("bom-fasteners")).toContainText("Spanplattenschraube 4 × 35");
  await expect(page.getByTestId("bom-fasteners-sum")).toContainText("5 Befestiger");
});
