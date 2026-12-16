import { describe, expect, it } from "vitest";
import { axisLock, chooseSnap, closestOnSegment, distance, dominantAxis, formatLength, rulerSegments } from "../src/core/measure";

const o = { x: 0, y: 0, z: 0 };

describe("measuring tool (Zollstock)", () => {
  it("measures the straight distance in mm", () => {
    expect(distance(o, { x: 300, y: 400, z: 0 })).toBe(500);
  });

  it("locks the line to the dominant axis", () => {
    const b = { x: 30, y: 1200, z: -15 };
    expect(dominantAxis(o, b)).toBe("y");
    expect(axisLock(o, b)).toEqual({ x: 0, y: 1200, z: 0 });
    expect(axisLock({ x: 5, y: 5, z: 5 }, b, "z")).toEqual({ x: 5, y: 5, z: -15 });
  });

  it("finds the closest point on an edge, clamped to its ends", () => {
    const a = { x: 0, y: 0, z: 0 };
    const b = { x: 100, y: 0, z: 0 };
    expect(closestOnSegment({ x: 40, y: 30, z: 0 }, a, b)).toEqual({ x: 40, y: 0, z: 0 });
    expect(closestOnSegment({ x: 150, y: 10, z: 0 }, a, b)).toEqual(b);
  });

  it("prefers corners over edges and ignores candidates out of reach", () => {
    const p = (x: number) => ({ x, y: 0, z: 0 });
    expect(chooseSnap([{ kind: "edge", point: p(1), px: 2 }, { kind: "vertex", point: p(2), px: 10 }])?.kind).toBe("vertex");
    expect(chooseSnap([{ kind: "vertex", point: p(2), px: 30 }, { kind: "edge", point: p(1), px: 6 }])?.kind).toBe("edge");
    expect(chooseSnap([{ kind: "edge", point: p(1), px: 20 }, { kind: "face", point: p(0), px: 0 }])).toBeNull();
    expect(chooseSnap([{ kind: "vertex", point: p(1), px: 9 }, { kind: "vertex", point: p(2), px: 3 }])?.point).toEqual(p(2));
  });

  it("splits the rule into 10 cm links that cover the whole line", () => {
    const segs = rulerSegments(o, { x: 0, y: 350, z: 0 }, 100);
    expect(segs).toHaveLength(4);
    expect(segs[0]![1].y).toBeCloseTo(100);
    expect(segs[3]![1].y).toBeCloseTo(350);
    expect(rulerSegments(o, o)).toEqual([]);
    // Very long lines are capped; the links get longer but still reach the end
    const long = rulerSegments(o, { x: 100000, y: 0, z: 0 }, 100, 50);
    expect(long).toHaveLength(50);
    expect(long[49]![1].x).toBeCloseTo(100000);
  });

  it("formats lengths in mm and cm (German)", () => {
    expect(formatLength(1234.4)).toEqual({ mm: "1.234 mm", cm: "123,4 cm" });
    expect(formatLength(50)).toEqual({ mm: "50 mm", cm: "5,0 cm" });
  });
});
