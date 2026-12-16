import type { Vec3 } from "./model";

/** A measuring line ("Zollstock") between two points in vehicle coordinates (mm). */
export interface MeasureLine {
  id: string;
  a: Vec3;
  b: Vec3;
}

export type MeasureAxis = "x" | "y" | "z";

/** What a measuring point snapped to: "point" = end of an existing line, "face" = plain surface point. */
export type SnapKind = "vertex" | "midpoint" | "edge" | "face" | "point";

export function distance(a: Vec3, b: Vec3): number {
  return Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z);
}

/** Axis with the largest share of the vector a -> b. */
export function dominantAxis(a: Vec3, b: Vec3): MeasureAxis {
  const dx = Math.abs(b.x - a.x);
  const dy = Math.abs(b.y - a.y);
  const dz = Math.abs(b.z - a.z);
  if (dx >= dy && dx >= dz) return "x";
  return dy >= dz ? "y" : "z";
}

/** Constrains b so the line a -> b runs parallel to one vehicle axis (the dominant one unless given). */
export function axisLock(a: Vec3, b: Vec3, axis: MeasureAxis = dominantAxis(a, b)): Vec3 {
  return { x: axis === "x" ? b.x : a.x, y: axis === "y" ? b.y : a.y, z: axis === "z" ? b.z : a.z };
}

/** Closest point to p on the segment a-b. */
export function closestOnSegment(p: Vec3, a: Vec3, b: Vec3): Vec3 {
  const abx = b.x - a.x;
  const aby = b.y - a.y;
  const abz = b.z - a.z;
  const len2 = abx * abx + aby * aby + abz * abz;
  if (len2 < 1e-12) return { ...a };
  const t = Math.min(1, Math.max(0, ((p.x - a.x) * abx + (p.y - a.y) * aby + (p.z - a.z) * abz) / len2));
  return { x: a.x + abx * t, y: a.y + aby * t, z: a.z + abz * t };
}

export interface SnapCandidate {
  kind: SnapKind;
  point: Vec3;
  /** Distance to the cursor in screen pixels. */
  px: number;
}

/** Snap radii in screen pixels: corners and existing points win over edges, edges over the plain surface point. */
export const SNAP_PX = { point: 14, vertex: 14, midpoint: 12, edge: 9 } as const;

const PRIORITY: Record<SnapKind, number> = { point: 0, vertex: 1, midpoint: 2, edge: 3, face: 4 };

/**
 * Picks the snap target: the closest candidate of the highest priority class within its pixel radius.
 * Returns null when nothing is close enough (the caller then uses the plain surface point).
 */
export function chooseSnap(candidates: SnapCandidate[]): SnapCandidate | null {
  let best: SnapCandidate | null = null;
  for (const c of candidates) {
    if (c.kind === "face") continue;
    if (c.px > SNAP_PX[c.kind]) continue;
    if (!best || PRIORITY[c.kind] < PRIORITY[best.kind] || (PRIORITY[c.kind] === PRIORITY[best.kind] && c.px < best.px)) best = c;
  }
  return best;
}

/**
 * Splits a -> b into alternating segments like the links of a folding rule.
 * Each entry is [from, to, index]; index parity decides the colour.
 */
export function rulerSegments(a: Vec3, b: Vec3, step = 100, maxSegments = 400): [Vec3, Vec3, number][] {
  const len = distance(a, b);
  if (len < 1e-6) return [];
  const n = Math.min(maxSegments, Math.max(1, Math.ceil(len / step)));
  const s = len / n > step ? len / n : step;
  const at = (d: number): Vec3 => {
    const t = Math.min(1, d / len);
    return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, z: a.z + (b.z - a.z) * t };
  };
  const out: [Vec3, Vec3, number][] = [];
  for (let i = 0; i < n; i++) out.push([at(i * s), at((i + 1) * s), i]);
  return out;
}

/** Length for the label: millimetres plus centimetres, German number format ("1.234 mm · 123,4 cm"). */
export function formatLength(mm: number): { mm: string; cm: string } {
  const r = Math.round(mm);
  return {
    mm: `${r.toLocaleString("de-DE")} mm`,
    cm: `${(Math.round(mm) / 10).toLocaleString("de-DE", { minimumFractionDigits: 1, maximumFractionDigits: 1 })} cm`,
  };
}
