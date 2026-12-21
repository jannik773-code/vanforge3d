import { describe, expect, it } from "vitest";
import { analyzeStatic } from "../src/core/analysis";
import { addLayer, applyBuildUp, migrateCeiling, moveLayer, switchVehicle } from "../src/core/buildUps";
import { battenCuts } from "../src/core/floorBuild";
import { buildInstructions } from "../src/core/instructions";
import type { Project } from "../src/core/model";
import { addPanel, createProject } from "../src/core/project";
import { parseProjectFile, serializeProject } from "../src/core/serialization";
import { layerItems } from "../src/core/weight";
import { minCeiling } from "../src/vehicle/contour";
import { projectGeometry, solidArea, solidVolume, type VehicleGeometry, type VehicleSolid } from "../src/vehicle/geometry";
import { buildUpSizes, CUSTOM_VAN, measurementsOf, PROACE_CITY, VEHICLE_DEFINITIONS, vehicleName } from "../src/vehicle/resolve";

/** Project with only the ceiling build-up switched on */
function ceilingProject(definitionId = PROACE_CITY.id, variant?: string, buildUp = "ceiling-battens"): Project {
  const p = createProject();
  switchVehicle(p, definitionId, variant);
  if (definitionId === PROACE_CITY.id && variant !== "L1") p.vehicle.bodyModel = "contour";
  applyBuildUp(p, buildUp, buildUpSizes(p.vehicle));
  return p;
}
const bent = (g: VehicleGeometry, layerId: string) => g.solids.filter((s) => s.layerId === layerId && s.sweep);
/** Lower or upper line of a bent solid in vehicle coordinates */
const line = (s: VehicleSolid, which: "outer" | "inner") => s.sweep![which].map((q) => ({ x: q.x + s.matrix.elements[12]!, z: q.z + s.matrix.elements[14]! }));

const VEHICLES = Object.values(VEHICLE_DEFINITIONS).flatMap((d) => d.variants.map((v) => [d.id, v.id] as const));

describe("curved ceiling", () => {
  it.each(VEHICLES)("%s %s: lining follows the roof, stays inside the body and keeps its thickness", (id, variant) => {
    const p = ceilingProject(id, variant);
    const g = projectGeometry(p);
    const [lining] = bent(g, "ceiling");
    const outer = line(lining!, "outer");
    const mid = outer.reduce((a, b) => (Math.abs(b.x) < Math.abs(a.x) ? b : a));
    // clearly bent, highest in the middle
    expect(mid.z - outer[0]!.z).toBeGreaterThan(40);
    expect(mid.z - outer.at(-1)!.z).toBeGreaterThan(40);
    const above = p.layers.find((l) => l.id === "ceiling-sub")!.thickness;
    for (const q of outer) expect(q.z).toBeLessThanOrEqual(g.roof(q.x) - above + 1.5);
    if (g.contour) for (const q of outer) expect(q.z).toBeLessThanOrEqual(minCeiling(g.contour, q.x, q.x, 100, 2100)! + 1);
    // reaches (almost) from wall to wall
    expect(outer.at(-1)!.x - outer[0]!.x).toBeGreaterThan(g.dims.W * 0.8);
    const t = p.layers.find((l) => l.id === "ceiling")!.thickness;
    expect(solidVolume(lining!) / solidArea(lining!)).toBeCloseTo(t, 1);
  });

  it("gains headroom in the middle compared with a flat lining under the lowest bow", () => {
    const p = ceilingProject();
    const curved = projectGeometry(p).usable;
    for (const l of p.layers) if (l.zone === "ceiling") l.curved = false;
    const flat = projectGeometry(p).usable;
    expect(curved.clearHeight - flat.clearHeight).toBeGreaterThan(70);
    expect(curved.clearHeightEdge).toBeLessThan(curved.clearHeight);
    expect(curved.roofCavity).toBeGreaterThan(20);
  });

  it("battens and insulation fill the width without gaps; both directions work", () => {
    for (const direction of ["length", "cross"] as const) {
      const p = ceilingProject();
      const sub = p.layers.find((l) => l.id === "ceiling-sub")!;
      sub.direction = direction;
      const g = projectGeometry(p);
      const parts = bent(g, "ceiling-sub");
      const battens = parts.filter((s) => s.layerPart === "batten");
      expect(battens.length).toBeGreaterThan(3);
      const area = parts.reduce((a, s) => a + solidArea(s), 0);
      const full = solidArea(bent(g, "ceiling")[0]!);
      expect(area / full).toBeGreaterThan(0.98);
      expect(area / full).toBeLessThan(1.04);
      const [cut] = battenCuts(p, g.solids);
      expect(cut!.zone).toBe("ceiling");
      expect(cut!.lengths[0]).toBeGreaterThan(direction === "length" ? 2000 : 1200);
      expect(cut!.lengths[0]).toBeLessThan(direction === "length" ? 2200 : 1600);
    }
  });

  it("collides at the low edge but not in the middle", () => {
    const p = ceilingProject();
    const top = projectGeometry(p).usable.clearHeight;
    const box = { x: 200, y: 200, z: 100 };
    addPanel(p, { name: "Mitte", size: box, position: { x: -100, y: 800, z: top - 110 } });
    expect(analyzeStatic(p, projectGeometry(p)).filter((i) => i.kind === "overlap")).toEqual([]);
    addPanel(p, { name: "Rand", size: box, position: { x: 420, y: 800, z: top - 110 } });
    expect(analyzeStatic(p, projectGeometry(p)).filter((i) => i.kind === "overlap").length).toBeGreaterThan(0);
  });

  it("weight and manual include the roof substructure", () => {
    const p = ceilingProject();
    const items = layerItems(p, projectGeometry(p));
    const board = items.find((i) => i.label === "Deckenverkleidung")!;
    // about 2.9 m² of 4 mm poplar (450 kg/m³)
    expect(board.kg).toBeGreaterThan(4.5);
    expect(board.kg).toBeLessThan(6);
    const steps = buildInstructions(p);
    expect(steps.some((s) => /Dachunterkonstruktion/.test(s.title) && s.text.some((t) => /Zuschnitt/.test(t)))).toBe(true);
  });

  it("older slat ceilings keep their flat insulation", () => {
    const p = ceilingProject();
    expect(migrateCeiling(p)).toBe(p);
    addPanel(p, { name: "Deckenlamelle Eiche 1" });
    expect(migrateCeiling(p).layers.filter((l) => l.zone === "ceiling").every((l) => l.curved === false)).toBe(true);
  });
});

describe("vehicles as data", () => {
  it.each(VEHICLES)("%s %s builds a complete geometry with every layer switched on", (id, variant) => {
    const p = createProject();
    switchVehicle(p, id, variant);
    for (const l of p.layers) l.enabled = true;
    const g = projectGeometry(p);
    const ms = measurementsOf(p);
    expect(g.dims.L).toBe(ms.get("cargo.floorLength")!.value);
    expect(g.usable.clearHeight).toBeGreaterThan(1000);
    expect(g.usable.clearHeightEdge).toBeGreaterThan(800);
    for (const s of g.solids) expect(Math.min(s.size.x, s.size.y, s.size.z)).toBeGreaterThan(0);
    const back = parseProjectFile(serializeProject(p));
    expect(back.vehicle).toEqual(p.vehicle);
  });

  it("switching the type drops measured values, takes over an untouched build-up and keeps an edited one", () => {
    const p = createProject();
    p.vehicle.overrides["cargo.maxHeight"] = { value: 1250, status: "GEMESSEN", verifiedAt: "2026-12-21T00:00:00Z", tolerance: 2 };
    switchVehicle(p, CUSTOM_VAN.id, "large");
    expect(p.vehicle.overrides).toEqual({});
    expect(p.vehicle.bodyModel).toBeUndefined();
    expect(p.layers.find((l) => l.id === "ins-wall")!.thickness).toBe(30);
    p.layers.find((l) => l.id === "ins-wall")!.thickness = 25;
    switchVehicle(p, PROACE_CITY.id);
    expect(p.layers.find((l) => l.id === "ins-wall")!.thickness).toBe(25);
    expect(p.vehicle.bodyModel).toBe("contour");
  });

  it("names the vehicle: own name first", () => {
    const p = createProject();
    expect(vehicleName(p.vehicle)).toBe("Toyota Proace City L2");
    p.vehicle.name = "Unser Bus";
    expect(vehicleName(p.vehicle)).toBe("Unser Bus");
  });

  it("rejects a file for a vehicle type this version does not know", () => {
    const p = createProject();
    p.vehicle.definitionId = "future-van";
    expect(() => parseProjectFile(serializeProject(p))).toThrow(/Fahrzeugtyp/);
  });
});

describe("editing the build-up", () => {
  it("adds, moves and replaces layers only in their zone", () => {
    const p = createProject();
    const walls = p.layers.filter((l) => l.zone === "wall").map((l) => l.id);
    const id = addLayer(p, "floor");
    moveLayer(p, id, -1);
    const floor = p.layers.filter((l) => l.zone === "floor").map((l) => l.id);
    expect(floor.at(-2)).toBe(id);
    applyBuildUp(p, "floor-floating", buildUpSizes(p.vehicle));
    expect(p.layers.filter((l) => l.zone === "floor").map((l) => l.id)).toEqual(["ins-floor", "floorboard", "vinyl"]);
    expect(p.layers.filter((l) => l.zone === "wall").map((l) => l.id)).toEqual(walls);
  });

  it("a new build-up keeps the surface material the user chose", () => {
    const p = createProject();
    applyBuildUp(p, "ceiling-glued", buildUpSizes(p.vehicle));
    p.layers.find((l) => l.id === "ceiling")!.materialId = "birch";
    applyBuildUp(p, "ceiling-battens", buildUpSizes(p.vehicle));
    expect(p.layers.find((l) => l.id === "ceiling")!.materialId).toBe("birch");
  });
});
