import type { BodyContour } from "./contour";

/**
 * Cross-section of the roof and of everything that follows its curve (ceiling lining, battens, insulation).
 *
 * The profile is the line a ceiling lining rests on: for a vehicle with a body contour the lowest roof bow at every
 * position across the van, otherwise a curve from the measured height in the middle and the crown
 * (`body.roofCrown`, how much the roof drops towards its edges).
 */

/** Height (mm) of the roof underside at x across the vehicle */
export type RoofProfile = (x: number) => number;

/** Pressed roofs are nearly flat in the middle and drop towards the rails; 3 fits the extracted contour best. */
const CROWN_EXPONENT = 3;

/** Roof curve without a contour: height in the middle, drop `crown` at the distance `half` from the centre line. */
export function crownProfile(H: number, crown: number, half: number): RoofProfile {
  return (x) => H - crown * Math.pow(Math.abs(x) / Math.max(1, half), CROWN_EXPONENT);
}

/** Lowest roof bow at every x between two stations; samples in between are interpolated. */
export function contourProfile(c: BodyContour, y0: number, y1: number, fallback: number): RoofProfile {
  const low = c.roofX.map((_, k) => {
    let best: number | null = null;
    c.stations.forEach((y, i) => {
      const v = c.ceiling[i]?.[k];
      if (y >= y0 && y <= y1 && v != null && (best === null || v < best)) best = v;
    });
    return best;
  });
  const pts = c.roofX.flatMap((x, k) => (low[k] === null ? [] : [{ x, z: low[k]! }]));
  if (pts.length < 2) return () => fallback;
  return (x) => {
    let i = pts.findIndex((p) => p.x >= x);
    i = i < 0 ? pts.length - 1 : Math.max(1, i);
    const a = pts[i - 1]!;
    const b = pts[i]!;
    return a.z + ((b.z - a.z) * (x - a.x)) / (b.x - a.x);
  };
}

/** Free height between the lowest bows and the roof skin in the middle of the van (room for insulation), mm */
export function roofCavity(c: BodyContour, y0: number, y1: number, profile: RoofProfile): number {
  const mid = c.roofX.reduce((best, x, k) => (Math.abs(x) < Math.abs(c.roofX[best]!) ? k : best), 0);
  const zs = c.stations.flatMap((y, i) => (y >= y0 && y <= y1 && c.ceiling[i]?.[mid] != null ? [c.ceiling[i]![mid]!] : [])).sort((a, b) => a - b);
  return zs.length ? Math.max(0, Math.round(zs[zs.length >> 1]! - profile(0))) : 0;
}

/**
 * Half width of a lining: from the middle outwards until the lining (thickness `depth`) meets the wall.
 * `wallAt(z)` = free half-width at height z.
 */
export function liningHalfWidth(profile: RoofProfile, depth: number, wallAt: (z: number) => number, limit: number): number {
  const STEP = 5;
  let x = 0;
  while (x + STEP <= limit) {
    const next = x + STEP;
    const z = profile(next);
    if (next > Math.min(wallAt(z), wallAt(z - depth))) break;
    x = next;
  }
  return x;
}

export interface SweepPoint {
  x: number;
  z: number;
}

/** Curved panel: cross-section between two lines with the same number of points, extruded along Y. */
export interface Sweep {
  outer: SweepPoint[];
  inner: SweepPoint[];
}

interface CurvePoint extends SweepPoint {
  /** unit normal, pointing up and out of the vehicle */
  nx: number;
  nz: number;
  /** arc length from the left end */
  s: number;
}

export interface RoofCurve {
  pts: CurvePoint[];
  length: number;
}

/** Samples the profile between -half and half with normals and arc length. */
export function roofCurve(profile: RoofProfile, half: number, step = 25): RoofCurve {
  const n = Math.max(2, Math.ceil((2 * half) / step));
  const pts: CurvePoint[] = [];
  let s = 0;
  for (let i = 0; i <= n; i++) {
    const x = -half + (2 * half * i) / n;
    const z = profile(x);
    const h = Math.min(50, half / 2);
    const x0 = Math.max(-half, x - h);
    const x1 = Math.min(half, x + h);
    const slope = (profile(x1) - profile(x0)) / Math.max(1e-6, x1 - x0);
    const l = Math.hypot(slope, 1);
    const prev = pts[i - 1];
    if (prev) s += Math.hypot(x - prev.x, z - prev.z);
    pts.push({ x, z, nx: -slope / l, nz: 1 / l, s });
  }
  return { pts, length: s };
}

/** Piece of a layer on the curve: arc range [s0, s1] (clamped to the curve), `depth` below the curve, thickness `t`. */
export function sweepOn(curve: RoofCurve, s0: number, s1: number, depth: number, t: number): Sweep {
  const at = (s: number): CurvePoint => {
    const found = curve.pts.findIndex((p) => p.s >= s - 1e-9);
    const i = found < 0 ? curve.pts.length - 1 : Math.max(1, found);
    const a = curve.pts[i - 1]!;
    const b = curve.pts[i] ?? a;
    const k = b.s > a.s ? Math.min(1, Math.max(0, (s - a.s) / (b.s - a.s))) : 0;
    const mix = (p: number, q: number) => p + (q - p) * k;
    return { x: mix(a.x, b.x), z: mix(a.z, b.z), nx: mix(a.nx, b.nx), nz: mix(a.nz, b.nz), s };
  };
  const run = [at(s0), ...curve.pts.filter((p) => p.s > s0 + 0.5 && p.s < s1 - 0.5), at(s1)];
  const line = (d: number) => run.map((p) => ({ x: p.x - p.nx * d, z: p.z - p.nz * d }));
  return { outer: line(depth), inner: line(depth + t) };
}

const lineLength = (l: SweepPoint[]) => l.slice(1).reduce((s, p, i) => s + Math.hypot(p.x - l[i]!.x, p.z - l[i]!.z), 0);

/** Developed width (mm): how wide the flat sheet is before it is bent */
export function sweepWidth(s: Sweep): number {
  return (lineLength(s.outer) + lineLength(s.inner)) / 2;
}

/** Area of the cross-section in mm² */
export function sweepSection(s: Sweep): number {
  let a = 0;
  for (let i = 1; i < s.outer.length; i++) {
    const q = [s.outer[i - 1]!, s.outer[i]!, s.inner[i]!, s.inner[i - 1]!];
    a += Math.abs(q.reduce((sum, p, k) => sum + p.x * q[(k + 1) % 4]!.z - q[(k + 1) % 4]!.x * p.z, 0)) / 2;
  }
  return a;
}
