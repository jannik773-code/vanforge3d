import { describe, expect, it } from "vitest";
import { analyzeStatic } from "../src/core/analysis";
import { computeBom } from "../src/core/bom";
import { applyFeltInlayCladding, FELT_INLAY_ROLE, withCladdingNote } from "../src/core/claddingPresets";
import type { PartNode, Project } from "../src/core/model";
import { validateCut } from "../src/core/panelCut";
import { createProject } from "../src/core/project";
import { parseProjectFile, serializeProject } from "../src/core/serialization";
import { buildPresetProject } from "../src/examples/presets";
import { buildVehicleGeometry } from "../src/vehicle/geometry";
import { PROACE_CITY, resolveMeasurements } from "../src/vehicle/resolve";

const ms = (p: Project) => resolveMeasurements(PROACE_CITY, p.vehicle.variant, p.vehicle.overrides);
const parts = (p: Project) => p.nodes.filter((n): n is PartNode => n.type === "part");
const named = (p: Project, re: RegExp) => parts(p).filter((n) => re.test(n.name));

describe("Wall cladding preset: felt + wood inlays", () => {
  it("builds the layer stack in the fields and around them", () => {
    const p = createProject();
    const r = applyFeltInlayCladding(p, ms(p));
    const hw = 1630 / 2;
    // 3 fields left, 2 right (behind the sliding door), one panel each across the centre bead
    expect(r.panels).toBe(5);
    const panels = named(p, /^Sichtpaneel/);
    expect(panels).toHaveLength(5);
    expect(panels.every((n) => n.materialId === "birch" && n.size.x === 4 && n.mount === "body")).toBe(true);
    // stack in the field: Alubutyl 2 + Armaflex 19 -> panel back face 21 mm from the bare wall
    const left = panels.find((n) => n.transform.position.x < 0)!;
    expect(left.transform.position.x).toBeCloseTo(-hw + 21, 5);
    const right = panels.find((n) => n.transform.position.x > 0)!;
    expect(right.transform.position.x + right.size.x).toBeCloseTo(hw - 21, 5);
    expect(named(p, /^Armaflex 19 mm Feld/)).toHaveLength(5);
    // Alubutyl covers 25–30 % of the field area
    expect(r.areas.butylM2 / r.areas.fieldM2).toBeGreaterThanOrEqual(0.25);
    expect(r.areas.butylM2 / r.areas.fieldM2).toBeLessThanOrEqual(0.3);
    // felt + Armaflex 6 around: same pieces, the fields are holes in them
    const felt = named(p, /^Stretchfilz/);
    expect(felt.length).toBeGreaterThan(0);
    expect(felt.every((n) => n.materialId === "felt-stretch-grey" && n.transform.position.x !== 0)).toBe(true);
    expect(felt.reduce((s, n) => s + (n.cut?.holes?.length ?? 0), 0)).toBe(r.panels + r.covers);
    for (const n of [...felt, ...panels]) if (n.cut) expect(validateCut(n.cut)).toEqual([]);
    expect(felt.filter((n) => /Radkasten/.test(n.name))).toHaveLength(6);
    // wheel arches: felt layer, wall layers off (felt is modelled as pieces)
    expect(p.layers.find((l) => l.zone === "wheelarch" && l.enabled)?.materialId).toBe("felt-stretch-grey");
    expect(p.layers.some((l) => l.zone === "wall" && l.enabled)).toBe(false);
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
    const issues = analyzeStatic(p, buildVehicleGeometry(ms(p), p.layers)).filter((i) => i.severity === "error");
    expect(issues.map((i) => i.message)).toEqual([]);
    const back = parseProjectFile(serializeProject(p));
    expect(back.nodes.length).toBe(p.nodes.length);
  });
});
