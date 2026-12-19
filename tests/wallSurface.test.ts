import { describe, expect, it } from "vitest";
import { analyzeStatic } from "../src/core/analysis";
import { addPanel, createProject } from "../src/core/project";
import { buildWallCladding, wallSurfaceFor } from "../src/core/wallCladding";
import { buildWallSurface } from "../src/core/wallSurface";
import type { Project } from "../src/core/model";
import { buildContour, type BodyContour } from "../src/vehicle/contour";
import { bodyModelOf, buildVehicleGeometry } from "../src/vehicle/geometry";
import { PROACE_CITY, resolveMeasurements } from "../src/vehicle/resolve";

const ms = (p: Project) => resolveMeasurements(PROACE_CITY, p.vehicle.variant, p.vehicle.overrides);
const geom = (p: Project) => buildVehicleGeometry(ms(p), p.layers, { bodyModel: bodyModelOf(p) });
const noWallLayers = (p: Project) => {
  for (const l of p.layers) if (l.zone === "wall") l.enabled = false;
  return p;
};

/** Synthetic body of another vehicle: flat walls at 700 mm with one deep recess per side, roof at 1300 mm */
function fakeContour(): BodyContour {
  const stations: number[] = [];
  for (let y = 25; y < 2000; y += 50) stations.push(y);
  const heights: number[] = [];
  for (let z = 12.5; z < 1300; z += 25) heights.push(z);
  const roofX: number[] = [];
  for (let x = -700; x <= 700; x += 50) roofX.push(x);
  const wall = (y0: number, y1: number) => stations.map((y) => heights.map((z) => (y > y0 && y < y1 && z > 500 && z < 900 ? 760 : 700)));
  return { stations, heights, roofX, left: wall(300, 1000), right: wall(700, 1300), rightOpen: wall(700, 1300), ceiling: stations.map(() => roofX.map(() => 1300)) } as unknown as BodyContour;
}

describe("Wall surface", () => {
  it("finds the stamped recesses of the reference contour and keeps the right side behind the sliding door", () => {
    const p = noWallLayers(createProject());
    const s = wallSurfaceFor(p, geom(p), ms(p));
    expect(s.source).toBe("contour");
    const left = s.fields.filter((f) => f.side === "left");
    const right = s.fields.filter((f) => f.side === "right");
    // two large fields left (rear and behind the B-pillar), one right behind the sliding door
    expect(left).toHaveLength(2);
    expect(right).toHaveLength(1);
    for (const f of s.fields) {
      expect(f.detected).toBe(true);
      expect(f.y1 - f.y0).toBeGreaterThan(500);
      expect(f.z0).toBeGreaterThan(500);
      expect(f.z1).toBeLessThan(1050);
      // the recess lies deeper than the steel just above and below it
      const bottom = s.inner(f.side, f, f.r)!;
      const above = s.inner(f.side, { ...f, z0: f.z1 + 60, z1: f.z1 + 90 })!;
      expect(bottom - above).toBeGreaterThan(30);
    }
    const door = s.sections.filter((x) => x.side === "right");
    expect(Math.max(...door.map((x) => x.y1))).toBeLessThan(1400);
  });

  it("works for any vehicle that ships a contour (synthetic body)", () => {
    const p = noWallLayers(createProject());
    const g = buildVehicleGeometry(ms(p), p.layers);
    const s = buildWallSurface({ geometry: g, measurements: ms(p), contour: fakeContour() });
    expect(s.fields.map((f) => [f.side, f.y0, f.y1, f.z0, f.z1])).toEqual([
      ["left", 300, 1000, 500, 900],
      ["right", 700, 1300, 500, 900],
    ]);
    // flat pieces rest on the steel: 700 around the recess, 760 inside it
    expect(s.inner("left", { y0: 400, y1: 900, z0: 600, z1: 800 })).toBe(760);
    expect(s.inner("left", { y0: 100, y1: 1200, z0: 600, z1: 800 })).toBe(700);
    // tiling around the recess covers the rest of the wall without overlapping it
    const sec = s.sections.find((x) => x.side === "left")!;
    const field = s.fields[0]!;
    const tiles = s.tile(sec, [field]);
    const area = tiles.reduce((a, t) => a + (t.y1 - t.y0) * (t.z1 - t.z0), 0);
    expect(area).toBeCloseTo((sec.y1 - sec.y0) * (sec.z1 - sec.z0) - (field.y1 - field.y0) * (field.z1 - field.z0), 0);
    expect(tiles.every((t) => t.x === 700 && (t.y1 <= field.y0 || t.y0 >= field.y1 || t.z1 <= field.z0 || t.z0 >= field.z1))).toBe(true);
  });

  it("flat nominal wall: estimated fields, pieces at the wall", () => {
    const p = noWallLayers(createProject());
    p.vehicle.variant = "L1";
    const g = geom(p);
    const s = wallSurfaceFor(p, g, ms(p));
    expect(s.source).toBe("nominal");
    expect(s.fields.length).toBeGreaterThan(0);
    expect(s.fields.every((f) => !f.detected)).toBe(true);
    expect(s.inner("left", s.fields[0]!)).toBe(g.dims.W / 2);
  });

  it("plain field and full cladding follow the contour without touching the body", () => {
    for (const bodyModel of ["nominal", "contour"] as const) {
      const p = noWallLayers(createProject());
      p.vehicle.bodyModel = bodyModel;
      const g = geom(p);
      const s = wallSurfaceFor(p, g, ms(p));
      for (const mode of ["fields", "full"] as const) {
        const q = structuredClone(p);
        const panels = buildWallCladding(g, ms(q), mode, 4, 5, { left: 0, right: 0 }, s);
        expect(panels.length).toBeGreaterThan(mode === "fields" ? 2 : 4);
        for (const x of panels) addPanel(q, { name: x.name, size: { x: 4, y: x.w, z: x.h }, thicknessAxis: "x", materialId: "poplar", position: { x: x.x, y: x.y, z: x.z }, mount: "body", ...(x.cut ? { cut: x.cut } : {}) });
        const errors = analyzeStatic(q, g).filter((i) => i.severity === "error");
        expect(errors.map((i) => i.message)).toEqual([]);
      }
      // the inlays of the contour van sit in the recesses, deeper than a flat lining would
      const fields = buildWallCladding(g, ms(p), "fields", 4, 5, { left: 0, right: 0 }, s);
      expect(fields.some((x) => x.side === "left" && -x.x > buildContour(ms(p)).modelWidthAt[600]! / 2)).toBe(true);
    }
  });
});
