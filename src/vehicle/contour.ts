import raw from "./data/proace-city-l2-contour.json";
import { variantOf, type VehicleRef } from "./resolve";
import type { ResolvedMeasurement } from "./types";

/**
 * Interior body contour of the Toyota Proace City L2, extracted from the reference model
 * (assets/vehicles/proace-city-l2, scripts/extract-vehicle-contour.mjs).
 *
 * The model is a visual reconstruction from photos and video, not a measured scan: every value here is an
 * estimate. Measured widths (measurement keys `body.widthAtZ…`) shift the contour at their height, so the planning
 * follows the real van once it has been measured.
 *
 * Samples: `halfWidth[side][station][height]` is the free distance in mm from the centre line to the first body
 * surface (inner pressings, pillars, rear portal, B-pillar). `null` means the ray left the body (door opening) or
 * hit a gap between panels.
 */
export interface ContourFile {
  source: { asset: string; version: string; file: string; sha256: string };
  stations: number[];
  heights: number[];
  roofX: number[];
  halfWidth: { left: (number | null)[][]; right: (number | null)[][]; slideDoor: (number | null)[][] };
  ceiling: (number | null)[][];
  service: { id: string; label: string; min: { x: number; y: number; z: number }; max: { x: number; y: number; z: number } }[];
  wheelhouse: Record<Side, { min: { x: number; y: number; z: number }; max: { x: number; y: number; z: number } }>;
  datum: Record<string, { x: number; y: number; z: number }>;
}

export type Side = "left" | "right";

/** Sample spacing of the extracted grid (mm) */
export const STATION_STEP = 50;
export const HEIGHT_STEP = 25;
export const ROOF_X_STEP = 50;

/** Heights at which a measured width corrects the model contour (measurement keys `body.widthAtZ<h>`) */
export const CONTOUR_CAL_HEIGHTS = [100, 250, 450, 600, 800, 1000] as const;
export const contourKey = (z: number) => `body.widthAtZ${z}`;

export const CONTOUR_FILE = raw as ContourFile;

/** Extracted contours by id (`variants[].contour` of the vehicle definition) */
const CONTOUR_FILES: Record<string, ContourFile> = { "proace-city-l2": CONTOUR_FILE };

/** Gaps between panels shorter than this many samples are closed with the narrower neighbour (conservative). */
const MAX_GAP = 4;

function fillGaps(col: (number | null)[]): (number | null)[] {
  const out = col.slice();
  let i = 0;
  while (i < out.length) {
    if (out[i] !== null) {
      i++;
      continue;
    }
    let j = i;
    while (j < out.length && out[j] === null) j++;
    const below = i > 0 ? out[i - 1] : null;
    const above = j < out.length ? out[j] : null;
    if (j - i <= MAX_GAP && below != null && above != null) {
      const v = Math.min(below, above);
      for (let k = i; k < j; k++) out[k] = v;
    }
    i = j;
  }
  return out;
}

export interface BodyContour {
  stations: number[];
  heights: number[];
  roofX: number[];
  /** Calibrated free half-width per side, station and height (door closed on the right) */
  left: (number | null)[][];
  right: (number | null)[][];
  /** Right side without the sliding door: null inside the door opening */
  rightOpen: (number | null)[][];
  /** Sliding door inner panel (closed) where the opening is */
  slideDoor: (number | null)[][];
  ceiling: (number | null)[][];
  service: ContourFile["service"];
  wheelhouse: ContourFile["wheelhouse"];
  datum: ContourFile["datum"];
  /** Applied width correction per side at each sampled height (mm, + = wider than the model) */
  correction: number[];
  /** Applied ceiling correction (mm) */
  ceilingCorrection: number;
  /** Model width (both sides) at the calibration heights, used as default of the measurement keys */
  modelWidthAt: Record<number, number>;
  source: ContourFile["source"];
}

function median(v: number[]): number {
  if (!v.length) return NaN;
  const s = v.slice().sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2;
}

/** Index of the sample nearest to v in an evenly spaced axis */
function nearest(axis: number[], v: number): number {
  const step = axis.length > 1 ? axis[1]! - axis[0]! : 1;
  return Math.max(0, Math.min(axis.length - 1, Math.round((v - axis[0]!) / step)));
}

/** Typical model width (sum of both sides) at height z: median over stations where both walls are closed. */
export function modelWidthAt(file: ContourFile, z: number): number {
  const h = nearest(file.heights, z);
  const ws: number[] = [];
  file.stations.forEach((_, i) => {
    const l = fillGaps(file.halfWidth.left[i]!)[h];
    const r = fillGaps(file.halfWidth.right[i]!)[h];
    if (l != null && r != null) ws.push(l + r);
  });
  return Math.round(median(ws));
}

/**
 * Builds the calibrated contour. A measured width (override of `body.widthAtZ<h>`) moves both walls by half the
 * difference to the model at that height; between calibration heights the correction is interpolated linearly,
 * outside it is held constant. A measured `cargo.maxHeight` moves the ceiling.
 */
export function buildContour(ms?: Map<string, ResolvedMeasurement>, file: ContourFile = CONTOUR_FILE): BodyContour {
  const modelW: Record<number, number> = {};
  for (const z of CONTOUR_CAL_HEIGHTS) modelW[z] = modelWidthAt(file, z);
  const pts: [number, number][] = [];
  for (const z of CONTOUR_CAL_HEIGHTS) {
    const m = ms?.get(contourKey(z));
    if (m && m.overridden && m.value !== null && Number.isFinite(m.value)) pts.push([z, (m.value - modelW[z]!) / 2]);
  }
  const corr = file.heights.map((z) => {
    if (!pts.length) return 0;
    if (z <= pts[0]![0]) return pts[0]![1];
    if (z >= pts.at(-1)![0]) return pts.at(-1)![1];
    for (let i = 1; i < pts.length; i++) {
      const [z0, c0] = pts[i - 1]!;
      const [z1, c1] = pts[i]!;
      if (z <= z1) return c0 + ((c1 - c0) * (z - z0)) / (z1 - z0);
    }
    return 0;
  });
  const apply = (grid: (number | null)[][]) => grid.map((col) => fillGaps(col).map((v, h) => (v === null ? null : v + corr[h]!)));
  const rightOpen = apply(file.halfWidth.right);
  const slideDoor = apply(file.halfWidth.slideDoor);
  const right = rightOpen.map((col, i) => col.map((v, h) => v ?? slideDoor[i]![h] ?? null));
  // Ceiling: a measured maximum height moves the whole roof (model maximum = highest sample)
  let ceilingCorrection = 0;
  const hMax = ms?.get("cargo.maxHeight");
  if (hMax?.overridden && hMax.value !== null) {
    const top = Math.max(...file.ceiling.flat().filter((v): v is number => v !== null));
    ceilingCorrection = hMax.value - top;
  }
  return {
    stations: file.stations,
    heights: file.heights,
    roofX: file.roofX,
    left: apply(file.halfWidth.left),
    right,
    rightOpen,
    slideDoor,
    ceiling: file.ceiling.map((row) => row.map((v) => (v === null ? null : v + ceilingCorrection))),
    service: file.service,
    wheelhouse: file.wheelhouse,
    datum: file.datum,
    correction: corr,
    ceilingCorrection,
    modelWidthAt: modelW,
    source: file.source,
  };
}

/** Samples whose cells [v - step/2, v + step/2] overlap [a, b] */
function cellRange(axis: number[], a: number, b: number): [number, number] {
  const step = axis.length > 1 ? axis[1]! - axis[0]! : 1;
  let i0 = Math.ceil((a - axis[0]! - step / 2) / step);
  let i1 = Math.floor((b - axis[0]! + step / 2) / step);
  i0 = Math.max(0, i0);
  i1 = Math.min(axis.length - 1, i1);
  return [i0, i1];
}

/**
 * Narrowest free half-width of one side over a box region (conservative: minimum of all samples whose cells touch
 * the region). null when no closed wall lies in the region (e.g. the sliding door opening).
 */
export function minHalfWidth(c: BodyContour, side: Side, y0: number, y1: number, z0: number, z1: number, doorClosed = true): number | null {
  const grid = side === "left" ? c.left : doorClosed ? c.right : c.rightOpen;
  const [s0, s1] = cellRange(c.stations, y0, y1);
  const [h0, h1] = cellRange(c.heights, z0, z1);
  let best: number | null = null;
  for (let i = s0; i <= s1; i++) for (let h = h0; h <= h1; h++) {
    const v = grid[i]?.[h];
    if (v != null && (best === null || v < best)) best = v;
  }
  return best;
}

/** Lowest ceiling (mm above the raw floor) over a footprint, crossbows included. */
export function minCeiling(c: BodyContour, x0: number, x1: number, y0: number, y1: number): number | null {
  const [s0, s1] = cellRange(c.stations, y0, y1);
  const [r0, r1] = cellRange(c.roofX, x0, x1);
  let best: number | null = null;
  for (let i = s0; i <= s1; i++) for (let k = r0; k <= r1; k++) {
    const v = c.ceiling[i]?.[k];
    if (v != null && (best === null || v < best)) best = v;
  }
  return best;
}

export interface WidthRow {
  z: number;
  /** Narrowest free width over the cargo length (pillars included), both walls closed */
  min: number | null;
  /** Station of the narrowest point */
  minAtY: number | null;
  /** Typical width (median over the length): the panel fields */
  typical: number | null;
  /** Widest point (recesses of the pressings) */
  max: number | null;
}

/**
 * Free width at height z along the cargo length (y from yFrom to yTo), reduced by wall build-up on each side.
 * The narrowest point decides whether a flat panel fits; the typical width is what a tape measure shows in a field.
 */
export function widthAtHeight(c: BodyContour, z: number, wallBuildUp = 0, yFrom = 50, yTo = 2150): WidthRow {
  const h = nearest(c.heights, z);
  const ws: { y: number; w: number }[] = [];
  c.stations.forEach((y, i) => {
    if (y < yFrom || y > yTo) return;
    const l = c.left[i]?.[h];
    const r = c.right[i]?.[h];
    if (l != null && r != null) ws.push({ y, w: l + r - 2 * wallBuildUp });
  });
  if (!ws.length) return { z, min: null, minAtY: null, typical: null, max: null };
  const lo = ws.reduce((a, b) => (b.w < a.w ? b : a));
  return { z, min: Math.round(lo.w), minAtY: lo.y, typical: Math.round(median(ws.map((x) => x.w))), max: Math.round(Math.max(...ws.map((x) => x.w))) };
}

/** Half-width profile of one side at height z along the length (for the slice display). */
export function profileAtHeight(c: BodyContour, side: Side, z: number, doorClosed = true): { y: number; x: number | null }[] {
  const h = nearest(c.heights, z);
  const grid = side === "left" ? c.left : doorClosed ? c.right : c.rightOpen;
  return c.stations.map((y, i) => ({ y, x: grid[i]?.[h] ?? null }));
}

export interface BodyClearance {
  left: number | null;
  right: number | null;
  ceiling: number | null;
}

/** Gaps between an axis-aligned box (vehicle mm) and the body: wall left/right and ceiling. Negative = penetration. */
export function clearanceToBody(c: BodyContour, min: { x: number; y: number; z: number }, max: { x: number; y: number; z: number }): BodyClearance {
  const l = minHalfWidth(c, "left", min.y, max.y, min.z, max.z);
  const r = minHalfWidth(c, "right", min.y, max.y, min.z, max.z);
  const ceil = minCeiling(c, min.x, max.x, min.y, max.y);
  return {
    left: l === null ? null : Math.round(min.x + l),
    right: r === null ? null : Math.round(r - max.x),
    ceiling: ceil === null ? null : Math.round(ceil - max.z),
  };
}

/** Distance between two datum points of the model (mm), for the scale check. */
export function datumDistance(c: BodyContour, a: string, b: string): number | null {
  const p = c.datum[a];
  const q = c.datum[b];
  if (!p || !q) return null;
  return Math.hypot(p.x - q.x, p.y - q.y, p.z - q.z);
}

export interface Cell {
  y0: number;
  y1: number;
  z0: number;
  z1: number;
  /** inner face of the body (free half-width) */
  x: number;
}

/**
 * Merges the sample grid of one side into few conservative boxes: consecutive heights whose free half-width
 * differs by at most `tol` become one band at the narrowest value, then identical bands of neighbouring stations
 * are joined. Every box reaches at least as far inward as every sample it covers (values snap inward to `quantum`).
 */
export function wallCells(c: BodyContour, grid: (number | null)[][], tol = 10, yMin = 0, yMax = Infinity, quantum = 5): Cell[] {
  const sy = STATION_STEP / 2;
  const sz = HEIGHT_STEP / 2;
  const columns: Cell[][] = c.stations.map((y, i) => {
    const out: Cell[] = [];
    if (y + sy <= yMin || y - sy >= yMax) return out;
    const col = grid[i]!;
    let run: Cell | null = null;
    let runMax = 0;
    col.forEach((raw, h) => {
      const z = c.heights[h]!;
      // Snap inward to the quantum so that neighbouring stations merge (never moves the wall outward)
      const v = raw === null ? null : Math.floor(raw / quantum) * quantum;
      if (v === null) {
        run = null;
        return;
      }
      if (run && Math.max(runMax, v) - Math.min(run.x, v) <= tol) {
        run.z1 = z + sz;
        run.x = Math.min(run.x, v);
        runMax = Math.max(runMax, v);
        return;
      }
      run = { y0: Math.max(yMin, y - sy), y1: Math.min(yMax, y + sy), z0: z - sz, z1: z + sz, x: v };
      runMax = v;
      out.push(run);
    });
    return out;
  });
  // Join along the length: same height band, inner face within tol
  const done: Cell[] = [];
  let open: Cell[] = [];
  for (const col of columns) {
    const next: Cell[] = [];
    for (const cell of col) {
      const prev = open.find((o) => o.z0 === cell.z0 && o.z1 === cell.z1 && Math.abs(o.x - cell.x) <= tol && Math.abs(o.y1 - cell.y0) < 1e-6);
      if (prev) {
        prev.y1 = cell.y1;
        prev.x = Math.min(prev.x, cell.x);
        next.push(prev);
        open = open.filter((o) => o !== prev);
      } else next.push(cell);
    }
    done.push(...open);
    open = next;
  }
  done.push(...open);
  return done;
}

/** Ceiling cells: same merging over the roof grid (x bands across, stations along). z = underside of the roof. */
export function ceilingCells(c: BodyContour, tol = 8): { x0: number; x1: number; y0: number; y1: number; z: number }[] {
  const sx = ROOF_X_STEP / 2;
  const sy = STATION_STEP / 2;
  const rows = c.stations.map((y, i) => {
    const out: { x0: number; x1: number; y0: number; y1: number; z: number; zMax: number }[] = [];
    let run: (typeof out)[number] | null = null;
    c.roofX.forEach((x, k) => {
      const v = c.ceiling[i]![k];
      if (v == null) {
        run = null;
        return;
      }
      if (run && Math.max(run.zMax, v) - Math.min(run.z, v) <= tol) {
        run.x1 = x + sx;
        run.z = Math.min(run.z, v);
        run.zMax = Math.max(run.zMax, v);
        return;
      }
      run = { x0: x - sx, x1: x + sx, y0: y - sy, y1: y + sy, z: v, zMax: v };
      out.push(run);
    });
    return out;
  });
  const done: { x0: number; x1: number; y0: number; y1: number; z: number }[] = [];
  let open: (typeof rows)[number] = [];
  for (const row of rows) {
    const next: typeof open = [];
    for (const cell of row) {
      const prev = open.find((o) => o.x0 === cell.x0 && o.x1 === cell.x1 && Math.abs(o.z - cell.z) <= tol && Math.abs(o.y1 - cell.y0) < 1e-6);
      if (prev) {
        prev.y1 = cell.y1;
        prev.z = Math.min(prev.z, cell.z);
        next.push(prev);
        open = open.filter((o) => o !== prev);
      } else next.push(cell);
    }
    done.push(...open);
    open = next;
  }
  done.push(...open);
  return done.map(({ x0, x1, y0, y1, z }) => ({ x0, x1, y0, y1, z }));
}

/**
 * Wall lining on the contour: flat panels rest on the innermost points of the wall section, so each height band
 * sits at the narrowest half-width of its section. Bands split where that minimum changes by more than `tol`
 * (e.g. the roof taper), which keeps the lining close to the steel without assuming one width for the whole wall.
 */
export function liningBands(c: BodyContour, grid: (number | null)[][], y0: number, y1: number, zFrom: number, zTo: number, tol = 20): { z0: number; z1: number; x: number }[] {
  const [s0, s1] = cellRange(c.stations, y0, y1);
  const sz = HEIGHT_STEP / 2;
  const out: { z0: number; z1: number; x: number; xMax: number }[] = [];
  let run: (typeof out)[number] | null = null;
  c.heights.forEach((z, h) => {
    if (z + sz <= zFrom || z - sz >= zTo) return;
    let m: number | null = null;
    for (let i = s0; i <= s1; i++) {
      const v = grid[i]?.[h];
      if (v != null && (m === null || v < m)) m = v;
    }
    if (m === null) {
      run = null;
      return;
    }
    if (run && Math.max(run.xMax, m) - Math.min(run.x, m) <= tol) {
      run.z1 = Math.min(zTo, z + sz);
      run.x = Math.min(run.x, m);
      run.xMax = Math.max(run.xMax, m);
      return;
    }
    run = { z0: Math.max(zFrom, z - sz), z1: Math.min(zTo, z + sz), x: m, xMax: m };
    out.push(run);
  });
  return out.map(({ z0, z1, x }) => ({ z0, z1, x }));
}

/** Vehicle variants that ship a reference body contour (the detailed model); others use the nominal boxes. */
export function hasReferenceContour(v: VehicleRef): boolean {
  return contourFileOf(v) !== null;
}

export function contourFileOf(v: VehicleRef): ContourFile | null {
  const id = variantOf(v).contour;
  return (id && CONTOUR_FILES[id]) || null;
}

/** Calibrated reference contour of a vehicle, null when its variant ships none */
export function referenceContour(v: VehicleRef, ms?: Map<string, ResolvedMeasurement>): BodyContour | null {
  const file = contourFileOf(v);
  return file ? buildContour(ms, file) : null;
}
