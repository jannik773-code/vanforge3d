import { describe, expect, it } from "vitest";
import { fromUV, parseTyped, pointAt, polylineLength, rectFromCorners, rectInfo, snapPoint, thinStroke, toUV, type Sketch, type SketchPlane } from "../src/core/sketch";
import { parseProjectFile, serializeProject } from "../src/core/serialization";
import { createProject } from "../src/core/project";

const floor: SketchPlane = { kind: "floor", offset: 18 };
const wallR: SketchPlane = { kind: "wallRight", offset: 815 };

describe("Sketches: planes", () => {
  it("floor: u=X, v=Y, Z = plane offset", () => {
    expect(fromUV(floor, { u: 100, v: 200 })).toEqual({ x: 100, y: 200, z: 18 });
    expect(toUV(floor, { x: 100, y: 200, z: 18 })).toEqual({ u: 100, v: 200 });
  });
  it("right wall: u=Y, v=Z, X = plane offset", () => {
    expect(fromUV(wallR, { u: 1500, v: 300 })).toEqual({ x: 815, y: 1500, z: 300 });
  });
});

describe("Sketches: input", () => {
  it("parses length, length<angle and rectangle sizes incl. decimal comma", () => {
    expect(parseTyped("1200")).toEqual({ length: 1200 });
    expect(parseTyped("1200<45")).toEqual({ length: 1200, angle: 45 });
    expect(parseTyped("600x400")).toEqual({ w: 600, h: 400 });
    expect(parseTyped("600*400")).toEqual({ w: 600, h: 400 });
    expect(parseTyped("12,5")).toEqual({ length: 12.5 });
    expect(parseTyped("abc")).toBeNull();
    expect(parseTyped("")).toBeNull();
  });
  it("point from length and angle is exact", () => {
    const p = pointAt({ u: 0, v: 0 }, 1200, 90);
    expect(p.u).toBeCloseTo(0, 6);
    expect(p.v).toBeCloseTo(1200, 6);
    const q = pointAt({ u: 10, v: 10 }, 100, 45);
    expect(Math.hypot(q.u - 10, q.v - 10)).toBeCloseTo(100, 2);
  });
});

describe("Sketches: snapping", () => {
  it("snaps angle to 15° and length to the grid", () => {
    const r = snapPoint({ u: 1003, v: 40 }, { u: 0, v: 0 }, { grid: 10, angleStep: 15, points: [], pointRadius: 5 });
    expect(r.kind).toBe("angle");
    expect(r.angleDeg).toBe(0);
    expect(r.length).toBe(1000);
    expect(r.p).toEqual({ u: 1000, v: 0 });
  });
  it("point snap takes precedence", () => {
    const r = snapPoint({ u: 498, v: 302 }, null, { grid: 10, angleStep: 15, points: [{ u: 500, v: 300 }], pointRadius: 8 });
    expect(r.kind).toBe("point");
    expect(r.p).toEqual({ u: 500, v: 300 });
  });
  it("without grid and angle the point stays free", () => {
    const r = snapPoint({ u: 12.3, v: 4.56 }, null, { grid: 0, angleStep: 0, points: [], pointRadius: 0 });
    expect(r.kind).toBe("free");
    expect(r.p).toEqual({ u: 12.3, v: 4.56 });
  });
});

describe("Sketches: geometry", () => {
  it("rectangle from two corners is axis-aligned; size and perimeter match", () => {
    const pts = rectFromCorners({ u: 100, v: 200 }, { u: 700, v: 600 }).map((q) => fromUV(floor, q));
    const s: Sketch = { id: "s1", name: "R", kind: "rect", plane: floor, points: pts, closed: true, color: "#000", visible: true };
    expect(rectInfo(s)).toEqual({ min: { u: 100, v: 200 }, w: 600, h: 400 });
    expect(polylineLength(pts, true)).toBeCloseTo(2000, 9);
  });
  it("freehand is thinned, end point is kept", () => {
    const raw = Array.from({ length: 101 }, (_, i) => ({ u: i, v: 0 }));
    const t = thinStroke(raw, 5);
    expect(t.length).toBeLessThan(25);
    expect(t[t.length - 1]).toEqual({ u: 100, v: 0 });
  });
  it("sketches are saved and loaded again", () => {
    const p = createProject();
    p.sketches = [{ id: "s1", name: "Linie 1", kind: "line", plane: floor, points: [{ x: 0, y: 0, z: 18 }, { x: 0, y: 1200, z: 18 }], closed: false, color: "#e0532f", visible: true }];
    const back = parseProjectFile(serializeProject(p));
    expect(back.sketches).toEqual(p.sketches);
  });
});
