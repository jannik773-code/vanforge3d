import { describe, expect, it } from "vitest";
import { analyzeStatic } from "../src/core/analysis";
import { computeBom } from "../src/core/bom";
import { applyFeltInlayCladding, FELT_INLAY_ROLE, withCladdingNote } from "../src/core/claddingPresets";
import type { PartNode, Project } from "../src/core/model";
import { validateCut } from "../src/core/panelCut";
import { createProject } from "../src/core/project";
import { parseProjectFile, serializeProject } from "../src/core/serialization";
import { buildPresetProject } from "../src/examples/presets";
import { bodyModelOf, buildVehicleGeometry } from "../src/vehicle/geometry";
import { PROACE_CITY, resolveMeasurements } from "../src/vehicle/resolve";

const ms = (p: Project) => resolveMeasurements(PROACE_CITY, p.vehicle.variant, p.vehicle.overrides);
const parts = (p: Project) => p.nodes.filter((n): n is PartNode => n.type === "part");
const named = (p: Project, re: RegExp) => parts(p).filter((n) => re.test(n.name));
/** distance of the visible (inner) face from the centre line */
const frontDistance = (n: PartNode) => (n.transform.position.x < 0 ? -(n.transform.position.x + n.size.x) : n.transform.position.x);
/** Does a lie over b by more than `lap` mm in the wall plane (felt may reach over the panel edge by 25 mm)? */
const overlapYZ = (a: PartNode, b: PartNode, lap = 26) =>
  a.transform.position.y < b.transform.position.y + b.size.y - lap && b.transform.position.y < a.transform.position.y + a.size.y - lap && a.transform.position.z < b.transform.position.z + b.size.z - lap && b.transform.position.z < a.transform.position.z + a.size.z - lap;

describe("Wall cladding preset: felt + wood inlays", () => {
  it("flat nominal wall: builds the layer stack in the estimated fields and around them", () => {
    const p = createProject();
    p.vehicle.variant = "L1"; // no reference contour: flat wall at the maximum width
    const r = applyFeltInlayCladding(p, ms(p));
    expect(r.surface).toBe("nominal");
    const hw = 1630 / 2;
    expect(r.panels).toBeGreaterThanOrEqual(3);
    const panels = named(p, /^Sichtpaneel/);
    expect(panels).toHaveLength(r.panels);
    expect(panels.every((n) => n.materialId === "birch" && n.size.x === 4 && n.mount === "body")).toBe(true);
    // stack in the field: Alubutyl 2 + Armaflex 19 -> panel back face 21 mm from the bare wall
    const left = panels.find((n) => n.transform.position.x < 0)!;
    expect(left.transform.position.x).toBeCloseTo(-hw + 21, 5);
    const right = panels.find((n) => n.transform.position.x > 0)!;
    expect(right.transform.position.x + right.size.x).toBeCloseTo(hw - 21, 5);
    expect(named(p, /^Armaflex 19 mm Feld/)).toHaveLength(r.panels);
    // Alubutyl covers 25–30 % of the field area
    expect(r.areas.butylM2 / r.areas.fieldM2).toBeGreaterThanOrEqual(0.25);
    expect(r.areas.butylM2 / r.areas.fieldM2).toBeLessThanOrEqual(0.3);
    // felt + Armaflex 6 around the fields, never over them
    const felt = named(p, /^Stretchfilz (links|rechts)/);
    expect(felt.length).toBeGreaterThan(0);
    expect(named(p, /^Armaflex 6 mm/)).toHaveLength(felt.length);
    expect(felt.every((n) => n.materialId === "felt-stretch-grey" && n.transform.position.x !== 0)).toBe(true);
    for (const f of felt) for (const q of panels) if (Math.sign(f.transform.position.x) === Math.sign(q.transform.position.x)) expect(overlapYZ(f, q)).toBe(false);
    for (const n of panels) if (n.cut) expect(validateCut(n.cut)).toEqual([]);
    expect(named(p, /^Stretchfilz Radkasten/)).toHaveLength(6);
    // wheel arches: felt layer, wall layers off (felt is modelled as pieces)
    expect(p.layers.find((l) => l.zone === "wheelarch" && l.enabled)?.materialId).toBe("felt-stretch-grey");
    expect(p.layers.some((l) => l.zone === "wall" && l.enabled)).toBe(false);
  });

  it("reference contour: inlays lie in the detected recesses, felt hugs the steel, nothing hits the body", () => {
    for (const bodyModel of [undefined, "contour"] as const) {
      const p = createProject();
      if (bodyModel) p.vehicle.bodyModel = bodyModel;
      const r = applyFeltInlayCladding(p, ms(p));
      expect(r.surface).toBe("contour");
      // two recesses left, one right behind the sliding door
      expect(r.panels).toBe(3);
      const panels = named(p, /^Sichtpaneel/);
      const felt = named(p, /^Stretchfilz (links|rechts)/);
      for (const q of panels) {
        // the panel front lies deeper (closer to the steel) than the felt on the rim above it: the recess stays
        const side = Math.sign(q.transform.position.x);
        const above = felt.filter((f) => Math.sign(f.transform.position.x) === side && f.transform.position.z >= q.transform.position.z + q.size.z && f.transform.position.y < q.transform.position.y + q.size.y && f.transform.position.y + f.size.y > q.transform.position.y);
        expect(above.length).toBeGreaterThan(0);
        const rimFront = Math.min(...above.map(frontDistance));
        expect(frontDistance(q)).toBeGreaterThan(rimFront + 10);
        for (const f of felt) if (Math.sign(f.transform.position.x) === side) expect(overlapYZ(f, q)).toBe(false);
      }
      const g = buildVehicleGeometry(ms(p), p.layers, { bodyModel: bodyModelOf(p) });
      const errors = analyzeStatic(p, g).filter((i) => i.severity === "error");
      expect(errors.map((i) => i.message)).toEqual([]);
      expect(p.meta.notes).toContain("Fahrzeugmodell");
    }
  });

  it("adds removable service covers low on the walls, the rear ones with a vent grille", () => {
    const p = createProject();
    const r = applyFeltInlayCladding(p, ms(p));
    expect(r.covers).toBeGreaterThanOrEqual(2);
    expect(r.grilles).toBe(2);
    const covers = named(p, /^Serviceblende/);
    expect(covers).toHaveLength(r.covers);
    // below the fields, above the floor
    for (const c of covers) expect(c.transform.position.z + c.size.z).toBeLessThan(420);
    const grilles = named(p, /^Lüftungsgitter/);
    expect(grilles.every((g) => (g.cut?.holes?.length ?? 0) >= 3)).toBe(true);
  });

  it("fastens every panel with finish washer, black countersunk screw and rivet nut or U-clip", () => {
    const p = createProject();
    applyFeltInlayCladding(p, ms(p));
    const bom = computeBom(p);
    const ids = bom.fasteners.map((f) => f.spec.id);
    expect(ids).toEqual(expect.arrayContaining(["iso10642-m4x30-black", "rivnut-m4", "finish-washer-4-black"]));
    const screws = bom.fasteners.find((f) => f.spec.id === "iso10642-m4x30-black")!;
    expect(screws.count).toBe(bom.fasteners.find((f) => f.spec.id === "rivnut-m4")!.count);
    expect(screws.costEur).toBeGreaterThan(0);

    const q = createProject();
    applyFeltInlayCladding(q, ms(q), { panelMaterial: "poplar", fixing: "uclip" });
    const ids2 = computeBom(q).fasteners.map((f) => f.spec.id);
    expect(ids2).toEqual(expect.arrayContaining(["sheet-cs-4.2x32-black", "uclip-4.2-black"]));
    expect(named(q, /^Sichtpaneel/).every((n) => n.materialId === "poplar")).toBe(true);
  });

  it("appears in the BOM and adds a cost section to the project notes", () => {
    const p = createProject();
    const r = applyFeltInlayCladding(p, ms(p));
    const bom = computeBom(p);
    const mats = bom.materialAreas.map((a) => `${a.materialName}|${a.thickness}`);
    expect(mats).toEqual(expect.arrayContaining(["Birke Multiplex|4", "4-Wege-Stretchfilz grau meliert|3", "Alubutyl 2 mm (Entdröhnung)|2"]));
    expect(r.total).toBeGreaterThan(150);
    expect(r.total).toBeLessThan(1000);
    expect(p.meta.notes).toContain("WANDVERKLEIDUNG");
    expect(p.meta.notes).toMatch(/SUMME ca\. [\d.]+ €/);
    // poplar is cheaper than birch
    const q = createProject();
    expect(applyFeltInlayCladding(q, ms(q), { panelMaterial: "poplar", fixing: "rivnut" }).total).toBeLessThan(r.total);
  });

  it("applying again replaces the earlier build instead of stacking it", () => {
    const p = buildPresetProject("festbett");
    const before = p.nodes.length;
    applyFeltInlayCladding(p, ms(p));
    const once = p.nodes.length;
    const notes = p.meta.notes;
    applyFeltInlayCladding(p, ms(p), { panelMaterial: "poplar", fixing: "uclip" });
    expect(p.nodes.filter((n) => n.type === "group" && n.role === FELT_INLAY_ROLE)).toHaveLength(1);
    expect(p.nodes.length).toBe(once);
    expect(once).toBeGreaterThan(before);
    expect(p.meta.notes.split("=== WANDVERKLEIDUNG").length).toBe(notes.split("=== WANDVERKLEIDUNG").length);
    expect(withCladdingNote("A", "x")).toContain("A\n\n=== WANDVERKLEIDUNG (PRESET) ===\nx\n");
  });

  it("does not collide with the body or its own layers and survives save/load", () => {
    const p = createProject();
    applyFeltInlayCladding(p, ms(p));
    const issues = analyzeStatic(p, buildVehicleGeometry(ms(p), p.layers, { bodyModel: bodyModelOf(p) })).filter((i) => i.severity === "error");
    expect(issues.map((i) => i.message)).toEqual([]);
    const back = parseProjectFile(serializeProject(p));
    expect(back.nodes.length).toBe(p.nodes.length);
  });
});
