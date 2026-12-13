import { describe, expect, it } from "vitest";
import { createProject } from "../src/core/project";
import type { Project } from "../src/core/model";
import { battenLayout, buildVehicleGeometry, floorOutline } from "../src/vehicle/geometry";
import { PROACE_CITY, resolveMeasurements } from "../src/vehicle/resolve";
import { battenCuts, ensureFloorSupport, migrateFloorBattens } from "../src/core/floorBuild";
import { layerItems } from "../src/core/weight";
import { buildInstructions } from "../src/core/instructions";
import { buildPresetProject } from "../src/examples/presets";

const geom = (p: Project) => buildVehicleGeometry(resolveMeasurements(PROACE_CITY, p.vehicle.variant, p.vehicle.overrides), p.layers);

describe("Bodenaufbau: Platte auf Lattung mit Armaflex", () => {
  it("verteilt Latten mit Randlatten und höchstens dem Achsabstand", () => {
    const { battens, gaps } = battenLayout(0, 2000, 40, 400);
    expect(battens[0]![0]).toBe(0);
    expect(battens.at(-1)![1]).toBeCloseTo(2000, 6);
    for (let i = 1; i < battens.length; i++) expect(battens[i]![0] - battens[i - 1]![0]).toBeLessThanOrEqual(400 + 1e-9);
    expect(gaps.length).toBe(battens.length - 1);
    // Latten + Lücken füllen die Fläche lückenlos
    const sum = battens.reduce((s, [a, b]) => s + b - a, 0) + gaps.reduce((s, [a, b]) => s + b - a, 0);
    expect(sum).toBeCloseTo(2000, 6);
  });

  it("spart die Radkästen aus und reicht zwischen den Heckpfosten bis zur Ladekante", () => {
    const r = floorOutline({ hw: 815, L: 2167, rDepth: 60, rearHalf: 600, archHalf: 614.5, ay0: 400, ay1: 1200 });
    const mid = r.find((x) => x.key === "mitte")!;
    expect(mid.x1).toBeCloseTo(614.5);
    expect(r.find((x) => x.key === "heck")!.y0).toBe(0);
    expect(r[0]!.key).toBe("vorne");
  });

  it("Bodenplatte einschalten ergänzt die Lattung und hebt den fertigen Boden", () => {
    const p = createProject();
    p.layers.find((l) => l.id === "floorboard")!.enabled = true;
    const note = ensureFloorSupport(p);
    expect(note).toBeTruthy();
    const sub = p.layers.find((l) => l.id === "subfloor")!;
    expect(sub.enabled).toBe(true);
    expect(sub.battens).toBeTruthy();
    const g = geom(p);
    expect(g.usable.finishedFloorZ).toBe(32);
    const battens = g.solids.filter((s) => s.layerId === "subfloor" && s.layerPart === "batten");
    const infill = g.solids.filter((s) => s.layerId === "subfloor" && s.layerPart === "infill");
    expect(battens.length).toBeGreaterThan(5);
    expect(infill.length).toBeGreaterThan(3);
    // Latten liegen auf dem Blech (Z 0), die Platte direkt darauf (Z 20)
    expect(battens.every((s) => s.matrix.elements[14] === 0 && s.size.z === 20)).toBe(true);
    const plate = g.solids.filter((s) => s.layerId === "floorboard");
    expect(plate.every((s) => s.matrix.elements[14] === 20)).toBe(true);
    // keine Bodenschicht ragt in einen Radkasten
    const archs = g.solids.filter((s) => s.kind === "wheelarch");
    for (const s of g.solids.filter((x) => x.layerId === "subfloor" || x.layerId === "floorboard"))
      for (const a of archs) {
        const sx0 = s.matrix.elements[12]!, sy0 = s.matrix.elements[13]!;
        const ax0 = a.matrix.elements[12]!, ay0 = a.matrix.elements[13]!;
        const overlapX = Math.min(sx0 + s.size.x, ax0 + a.size.x) - Math.max(sx0, ax0);
        const overlapY = Math.min(sy0 + s.size.y, ay0 + a.size.y) - Math.max(sy0, ay0);
        expect(overlapX > 0.5 && overlapY > 0.5).toBe(false);
      }
    // zweiter Aufruf ändert nichts mehr
    expect(ensureFloorSupport(p)).toBeNull();
  });

  it("Gewicht, Zuschnitt und Bauanleitung kennen die Latten", () => {
    const p = buildPresetProject("klappsofa", "day");
    const g = geom(p);
    const cuts = battenCuts(p, g.solids);
    expect(cuts.length).toBe(1);
    expect(cuts[0]!.totalM).toBeGreaterThan(8);
    const w = layerItems(p, g).find((i) => /Latten/.test(i.label))!;
    expect(w.kg).toBeGreaterThan(2);
    expect(w.kg).toBeLessThan(15);
    const steps = buildInstructions(p);
    expect(steps.some((s) => /Latten/.test(s.title) && s.text.some((t) => /Zuschnitt/.test(t)))).toBe(true);
  });

  it("ältere Projekte: Armaflex unter der Holzplatte wird zur Lattung, abgeschaltete bleibt aus", () => {
    const p = buildPresetProject("klappsofa", "day");
    const ins = p.layers.find((l) => l.id === "ins-floor")!;
    delete ins.battens;
    const m = migrateFloorBattens(p);
    expect(m.layers.find((l) => l.id === "ins-floor")!.battens).toBeTruthy();
    ins.battens = null;
    expect(migrateFloorBattens(p)).toBe(p);
  });
});
