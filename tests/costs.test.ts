import { describe, expect, it } from "vitest";
import { computeCostPlan, costPlanToCsv, estimateCosts, hardwarePrice, materialPricePerM2 } from "../src/core/costs";
import { addPanel, createProject } from "../src/core/project";
import { applyMaterialSwap, lateralBalance, savingIdeas } from "../src/core/weight";
import { parseProjectFile, serializeProject } from "../src/core/serialization";
import { buildPresetProject } from "../src/examples/presets";
import type { Project } from "../src/core/model";
import { buildVehicleGeometry } from "../src/vehicle/geometry";
import { PROACE_CITY, resolveMeasurements } from "../src/vehicle/resolve";

const geom = (p: Project) => buildVehicleGeometry(resolveMeasurements(PROACE_CITY, p.vehicle.variant, p.vehicle.overrides), p.layers);

describe("Cost planner", () => {
  it("prices materials by own price first, then by reference price per thickness", () => {
    const p = createProject();
    const birch = p.materials.find((m) => m.id === "birch")!;
    expect(materialPricePerM2(birch, 15)).toEqual({ eur: 45, estimated: true });
    birch.pricePerM2 = 52;
    expect(materialPricePerM2(birch, 15)).toEqual({ eur: 52, estimated: false });
    expect(materialPricePerM2(undefined, 15)).toBeNull();
    expect(hardwarePrice("Vollauszug links – Topfschublade")?.eur).toBe(14);
    expect(hardwarePrice("Schwerlastauszug links (mit Verriegelung)")?.eur).toBe(45);
    expect(hardwarePrice("Irgendwas")).toBeNull();
  });

  it("buys whole sheets: one small panel costs a full birch sheet", () => {
    const p = createProject();
    addPanel(p, { name: "Testplatte", size: { x: 400, y: 300, z: 15 }, materialId: "birch" });
    const { lines } = estimateCosts(p);
    const sheet = lines.find((l) => l.category === "panels")!;
    expect(sheet.eur).toBeCloseTo(2.5 * 1.25 * 45, 2);
    expect(sheet.estimated).toBe(true);
  });

  it("compares target and actual per category and forecasts the larger", () => {
    const p = createProject();
    addPanel(p, { name: "Testplatte", size: { x: 400, y: 300, z: 15 }, materialId: "birch" });
    p.planning = {
      costs: {
        budgetEur: 500,
        planned: [{ id: "a", label: "Powerstation", category: "electrics", eur: 300 }],
        expenses: [
          { id: "b", label: "Birke", category: "panels", eur: 180, date: "2026-12-01" },
          { id: "c", label: "Kabel", category: "electrics", eur: 40 },
        ],
      },
    };
    const plan = computeCostPlan(p);
    const panels = plan.byCategory.find((c) => c.category === "panels")!;
    const electrics = plan.byCategory.find((c) => c.category === "electrics")!;
    expect(panels.plannedEur).toBeCloseTo(140.63, 2);
    expect(panels.actualEur).toBe(180);
    expect(electrics.plannedEur).toBe(300);
    expect(plan.actualEur).toBe(220);
    expect(plan.forecastEur).toBeCloseTo(180 + 300, 2);
    expect(plan.remainingEur).toBeCloseTo(20, 2);
    expect(plan.level).toBe("warn");
    const csv = costPlanToCsv(plan, "Test");
    expect(csv).toContain("Powerstation");
    expect(csv.split("\r\n").length).toBeGreaterThan(5);
  });

  it("estimates a preset in a plausible range and lists products and fittings", () => {
    const p = buildPresetProject("klappsofa");
    const plan = computeCostPlan(p, geom(p));
    expect(plan.estimateEur).toBeGreaterThan(800);
    expect(plan.estimateEur).toBeLessThan(6000);
    for (const c of ["panels", "products", "hardware", "layers"] as const) expect(plan.byCategory.find((x) => x.category === c)!.plannedEur, c).toBeGreaterThan(0);
  });

  it("stores budget, target items and expenses in the project file", () => {
    const p = createProject();
    p.planning = { costs: { budgetEur: 4000, expenses: [{ id: "x", label: "Schrauben", category: "hardware", eur: 12.5, date: "2026-12-18" }] } };
    const back = parseProjectFile(serializeProject(p));
    expect(back.planning?.costs).toEqual(p.planning.costs);
  });
});

describe("Weight manager", () => {
  it("splits the build into left and right", () => {
    const p = createProject();
    addPanel(p, { name: "Links", size: { x: 15, y: 1000, z: 600 }, position: { x: -700, y: 0, z: 0 }, materialId: "birch" });
    const lat = lateralBalance(p);
    expect(lat.rightKg).toBe(0);
    expect(lat.leftKg).toBeGreaterThan(5);
    expect(lat.centerX).toBeLessThan(-600);
  });

  it("suggests poplar for birch furniture panels and applies the swap", () => {
    const p = buildPresetProject("klappsofa");
    const ideas = savingIdeas(p);
    const swap = ideas.find((i) => i.fromMaterialId === "birch" && i.toMaterialId === "poplar");
    expect(swap).toBeDefined();
    expect(swap!.savingKg).toBeGreaterThan(3);
    const n = applyMaterialSwap(p, "birch", "poplar");
    expect(n).toBeGreaterThan(0);
    expect(savingIdeas(p).some((i) => i.fromMaterialId === "birch")).toBe(false);
  });
});
