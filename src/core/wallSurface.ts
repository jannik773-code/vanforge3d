import type { VehicleGeometry } from "../vehicle/geometry";
import { HEIGHT_STEP, minCeiling, STATION_STEP, type BodyContour } from "../vehicle/contour";
import type { ResolvedMeasurement } from "../vehicle/types";

/**
 * Wall surface for lining the side walls: where the steel is, how far it is from the centre line and where its
 * stamped recesses (panel fields) lie. Cladding builders ask this surface instead of assuming a flat wall at the
 * maximum width, so the lining follows whatever body the project uses:
 *  - "contour": a sampled body contour (the reference model of the vehicle; estimated, calibrated by measured widths).
 *    Recesses are detected from the samples, pieces rest on the innermost steel of their region.
 *  - "nominal": vehicles without a contour. The wall is the flat collision wall with the roof taper; fields are the
 *    estimated pattern of the cargo interior (wallFields).
 * Any vehicle that ships a contour grid gets the fitted lining without changes here.
 *
 * Coordinates are vehicle mm: x across (left negative), y from the rear portal forward, z up from the raw floor.
 * A "free half-width" is the distance from the centre line to the inner face of the steel.
 */

export type WallSide = "left" | "right";

export interface WallRect {
  y0: number;
  y1: number;
  z0: number;
  z1: number;
}

/** Continuous piece of side wall (between rear portal, door opening and cab) that can be lined */
export interface WallSection extends WallRect {
  side: WallSide;
}

/** Stamped recess of the side wall that takes an inlay panel */
export interface SurfaceField extends WallRect {
  side: WallSide;
  /** corner radius of the panel (mm) */
  r: number;
  /** true when found in the contour, false for the estimated pattern of a flat wall */
  detected: boolean;
  /** estimated wide field with a vertical centre bead (two panels in the plain field cladding) */
  split?: boolean;
}

/** Flat lining piece resting on the wall: `x` is the free half-width of its back face */
export interface LiningPiece extends WallRect {
  side: WallSide;
  x: number;
}

export interface TileOptions {
  /** pieces merge while the steel under them varies by at most this much (mm) */
  tol?: number;
  /** longest piece along the van (sheet format) */
  maxLength?: number;
  /** smallest piece edge; shorter steps are merged into the neighbour */
  minSize?: number;
  /** use only every n-th sample edge as possible joint (coarser, fewer pieces) */
  step?: number;
}

export interface WallSurface {
  source: "contour" | "nominal";
  sections: WallSection[];
  fields: SurfaceField[];
  /** Free half-width a flat piece over the region rests at (innermost steel, collision walls included); null = no wall */
  inner(side: WallSide, r: WallRect, cornerRadius?: number): number | null;
  /**
   * Splits a section into flat pieces that hug the wall: the region outside `exclude` is cut into rectangles at all
   * exclusion edges and wherever the wall steps by more than `tol`, then neighbours resting within `tol` are merged.
   */
  tile(section: WallSection, exclude: WallRect[], opts?: TileOptions): LiningPiece[];
}

/** Grid of free half-widths: `cols[side][station][height]`, null where there is no wall (door opening, vents). */
interface Grid {
  stations: number[];
  heights: number[];
  cols: Record<WallSide, (number | null)[][]>;
}

const SY = STATION_STEP / 2;
const SZ = HEIGHT_STEP / 2;
/** A recess must be at least this much deeper than the steel around it */
const RECESS_DEPTH = 45;
/** Window (mm each way) in which the surrounding steel of a cell is looked for */
const RECESS_WINDOW = 400;
/** Smallest recess that takes a panel */
const FIELD_MIN_W = 250;
const FIELD_MIN_H = 200;
/** Cells this close to the typical depth of a recess count as its flat bottom (bridges stiffening beads) */
const FLAT_TOL = 25;

const r1 = (v: number) => Math.round(v * 10) / 10;

/** Does the box [y0, y1] × [z0, z1] reach into the rectangle with rounded corners (radius cr)? */
function touchesRounded(r: WallRect, cr: number, y0: number, y1: number, z0: number, z1: number): boolean {
  const k = Math.max(0, Math.min(cr, (r.y1 - r.y0) / 2, (r.z1 - r.z0) / 2));
  // distance between the box and the core rectangle (the rounded rectangle is the core grown by k)
  const dy = Math.max(0, r.y0 + k - y1, y0 - (r.y1 - k));
  const dz = Math.max(0, r.z0 + k - z1, z0 - (r.z1 - k));
  return Math.hypot(dy, dz) < k - 0.5 || (k === 0 && y1 > r.y0 + 0.5 && y0 < r.y1 - 0.5 && z1 > r.z0 + 0.5 && z0 < r.z1 - 0.5);
}

/** Index range of samples whose cells overlap [a, b] by more than half a millimetre */
function overlapRange(axis: number[], half: number, a: number, b: number): [number, number] {
  let i0 = axis.length;
  let i1 = -1;
  axis.forEach((v, i) => {
    if (v + half > a + 0.5 && v - half < b - 0.5) {
      i0 = Math.min(i0, i);
      i1 = Math.max(i1, i);
    }
  });
  return [i0, i1];
}

export interface SurfaceInput {
  geometry: VehicleGeometry;
  measurements: Map<string, ResolvedMeasurement>;
  /** Body contour of the vehicle if it has one (also when collision still uses the nominal boxes) */
  contour?: BodyContour | undefined;
  /** Estimated field pattern for flat walls */
  estimatedFields?: () => SurfaceField[];
}

export function buildWallSurface({ geometry, measurements, contour, estimatedFields }: SurfaceInput): WallSurface {
  const v = (id: string, fb: number) => measurements.get(id)?.value ?? fb;
  const { W, H, L } = geometry.dims;
  const hw = W / 2;
  const wallT = geometry.usable.wallBuildUp;
  const floorZ = geometry.usable.finishedFloorZ;
  const rDepth = v("door.rearPillarDepth", 60);
  const zTaper = Math.min(v("body.wallTaperStartZ", 950), H - 1);
  const roofW = v("body.roofWidth", W);
  const door = geometry.solids.find((s) => s.id === "opening-side");
  const d0 = door ? door.matrix.elements[13]! : L;
  const d1 = door ? d0 + door.size.y : L;
  const dH = door ? door.size.z : 0;
  const nominalCollision = geometry.bodyModel !== "contour";

  /** Flat nominal wall with the roof taper, evaluated at the top of a cell (conservative on the slope) */
  const nominalAt = (side: WallSide, y: number, z: number): number | null => {
    if (z - SZ >= H) return null;
    if (side === "right" && y + SY > d0 && y - SY < d1 && z - SZ < dH) return null;
    const zt = z + SZ;
    const taper = zt <= zTaper ? 0 : (Math.max(0, hw - roofW / 2) * Math.min(1, (zt - zTaper) / Math.max(1, geometry.dims.roofEdgeZ - zTaper)));
    return hw - taper;
  };

  let grid: Grid;
  if (contour) {
    // Contour samples; with nominal collision boxes the flat collision wall (and its door opening) still limits them
    const lim = (side: WallSide, g: (number | null)[][]) =>
      g.map((col, i) =>
        col.map((val, h) => {
          if (val === null) return null;
          if (!nominalCollision) return val;
          const n = nominalAt(side, contour.stations[i]!, contour.heights[h]!);
          return n === null ? null : Math.min(val, n);
        }),
      );
    grid = { stations: contour.stations, heights: contour.heights, cols: { left: lim("left", contour.left), right: lim("right", contour.rightOpen) } };
  } else {
    const stations: number[] = [];
    for (let y = SY; y < L; y += STATION_STEP) stations.push(y);
    const heights: number[] = [];
    for (let z = SZ; z < H; z += HEIGHT_STEP) heights.push(z);
    const col = (side: WallSide) => stations.map((y) => heights.map((z) => nominalAt(side, y, z)));
    grid = { stations, heights, cols: { left: col("left"), right: col("right") } };
  }

  // Collision walls of the geometry (axis-aligned boxes): pieces never rest deeper than their inner faces
  const walls = geometry.solids
    .filter((s) => s.collides && !s.doorLeaf && s.kind === "body" && (s.zone === "wallLeft" || s.zone === "wallRight"))
    .filter((s) => Math.abs(s.matrix.elements[0]! - 1) < 1e-9 && Math.abs(s.matrix.elements[5]! - 1) < 1e-9)
    .map((s) => {
      const e = s.matrix.elements;
      const x0 = e[12]!;
      return { side: (s.zone === "wallLeft" ? "left" : "right") as WallSide, inner: s.zone === "wallLeft" ? -(x0 + s.size.x) : x0, y0: e[13]!, y1: e[13]! + s.size.y, z0: e[14]!, z1: e[14]! + s.size.z };
    });

  const inner = (side: WallSide, r: WallRect, cornerRadius = 0): number | null => {
    const [s0, s1] = overlapRange(grid.stations, SY, r.y0, r.y1);
    const [h0, h1] = overlapRange(grid.heights, SZ, r.z0, r.z1);
    let m: number | null = null;
    for (let i = s0; i <= s1; i++)
      for (let h = h0; h <= h1; h++) {
        const val = grid.cols[side][i]?.[h];
        const y = grid.stations[i]!;
        const z = grid.heights[h]!;
        if (val != null && (m === null || val < m) && touchesRounded(r, cornerRadius, y - SY, y + SY, z - SZ, z + SZ)) m = val;
      }
    if (m === null) return null;
    for (const w of walls) if (w.side === side && w.y1 > r.y0 + 0.5 && w.y0 < r.y1 - 0.5 && w.z1 > r.z0 + 0.5 && w.z0 < r.z1 - 0.5 && touchesRounded(r, cornerRadius, w.y0, w.y1, w.z0, w.z1)) m = Math.min(m, w.inner);
    return Math.floor(m - wallT);
  };

  // ---- sections: stations whose wall reaches over a similar height band form one section
  const sections: WallSection[] = [];
  const yEnd = L - 20;
  for (const side of ["left", "right"] as const) {
    const cols = grid.cols[side];
    let cur: (WallSection & { his: number; los: number }) | null = null;
    grid.stations.forEach((y, i) => {
      const col = cols[i]!;
      const idx = col.map((x, h) => (x === null ? -1 : h)).filter((h) => h >= 0);
      let band: { lo: number; hi: number } | null = null;
      if (idx.length) {
        const lo = grid.heights[idx[0]!]! - SZ;
        const hi = grid.heights[idx.at(-1)!]! + SZ;
        // a column counts when most of its span is steel (vent holes and gaps between panels are allowed)
        if ((idx.length * HEIGHT_STEP) / (hi - lo) >= 0.6 && hi - lo >= 100) band = { lo, hi };
      }
      const ya = Math.max(rDepth, y - SY);
      const yb = Math.min(yEnd, y + SY);
      if (!band || yb - ya < 1) {
        cur = null;
        return;
      }
      if (cur && Math.abs(cur.los - band.lo) <= 60 && Math.abs(cur.his - band.hi) <= 60 && Math.abs(cur.y1 - ya) < 1) {
        cur.y1 = yb;
        cur.z0 = Math.max(cur.z0, band.lo);
        cur.z1 = Math.min(cur.z1, band.hi);
        return;
      }
      cur = { side, y0: ya, y1: yb, z0: band.lo, z1: band.hi, los: band.lo, his: band.hi };
      sections.push(cur);
    });
  }
  const out: WallSection[] = [];
  for (const s of sections as (WallSection & { his: number; los: number })[]) {
    let z1 = s.z1;
    if (contour) {
      // stay below the roof and its crossbows next to the wall
      const xa = s.side === "left" ? -hw : hw - 150;
      const ceil = minCeiling(contour, xa, xa + 150, s.y0, s.y1);
      if (ceil !== null) z1 = Math.min(z1, ceil - 5);
    } else z1 = Math.min(z1, H - 5);
    const z0 = Math.max(s.z0, floorZ);
    if (s.y1 - s.y0 >= 100 && z1 - z0 >= 100) out.push({ side: s.side, y0: r1(s.y0), y1: r1(s.y1), z0: r1(z0), z1: r1(z1) });
  }

  const fields = contour ? detectFields(grid, out, floorZ) : [];
  const fieldsFinal = !contour && estimatedFields ? estimatedFields() : fields;

  const tile = (section: WallSection, exclude: WallRect[], opts: TileOptions = {}): LiningPiece[] => tileSection(section, exclude, inner, grid, opts);

  return { source: contour ? "contour" : "nominal", sections: out, fields: fieldsFinal, inner, tile };
}

/**
 * Finds the stamped recesses: cells at least RECESS_DEPTH deeper than the shallowest steel within RECESS_WINDOW,
 * joined to connected regions. Each region gives the largest rectangle that lies in the recess (stamped corners
 * may be round, so the corner cells are allowed to be shallower).
 */
function detectFields(grid: Grid, sections: WallSection[], floorZ: number): SurfaceField[] {
  const out: SurfaceField[] = [];
  const ws = Math.round(RECESS_WINDOW / STATION_STEP);
  const wh = Math.round(RECESS_WINDOW / HEIGHT_STEP);
  for (const sec of sections) {
    const cols = grid.cols[sec.side];
    const [s0, s1] = overlapRange(grid.stations, SY, sec.y0, sec.y1);
    const [h0, h1] = overlapRange(grid.heights, SZ, Math.max(sec.z0, floorZ), sec.z1);
    if (s1 < s0 || h1 < h0) continue;
    const ns = s1 - s0 + 1;
    const nh = h1 - h0 + 1;
    const val = (i: number, h: number) => cols[s0 + i]?.[h0 + h] ?? null;
    const rec: boolean[][] = [];
    for (let i = 0; i < ns; i++) {
      rec.push([]);
      for (let h = 0; h < nh; h++) {
        const x = val(i, h);
        let ref = Infinity;
        if (x !== null)
          for (let a = Math.max(0, i - ws); a <= Math.min(ns - 1, i + ws); a++)
            for (let b = Math.max(0, h - wh); b <= Math.min(nh - 1, h + wh); b++) {
              const y = val(a, b);
              if (y !== null && y < ref) ref = y;
            }
        rec[i]!.push(x !== null && x - ref >= RECESS_DEPTH);
      }
    }
    // connected regions (4-neighbourhood)
    const seen = rec.map((c) => c.map(() => false));
    for (let i = 0; i < ns; i++)
      for (let h = 0; h < nh; h++) {
        if (!rec[i]![h] || seen[i]![h]) continue;
        const stack: [number, number][] = [[i, h]];
        seen[i]![h] = true;
        let [a0, a1, b0, b1] = [i, i, h, h];
        while (stack.length) {
          const [a, b] = stack.pop()!;
          a0 = Math.min(a0, a);
          a1 = Math.max(a1, a);
          b0 = Math.min(b0, b);
          b1 = Math.max(b1, b);
          for (const [da, db] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
            const p = a + da;
            const q = b + db;
            if (p >= 0 && p < ns && q >= 0 && q < nh && rec[p]![q] && !seen[p]![q]) {
              seen[p]![q] = true;
              stack.push([p, q]);
            }
          }
        }
        const outer = shrinkToRecess(rec, a0, a1, b0, b1);
        if (!outer) continue;
        // the panel lies on the flat bottom of the recess; the sloped flanks stay for the felt
        const vals: number[] = [];
        for (let a = outer.a0; a <= outer.a1; a++) for (let b = outer.b0; b <= outer.b1; b++) if (rec[a]![b]) vals.push(val(a, b)!);
        vals.sort((p, q) => p - q);
        const bottom = vals[vals.length >> 1]! - FLAT_TOL;
        const flat = rec.map((c, a) => c.map((r, b) => r && val(a, b)! >= bottom));
        const rect = shrinkToRecess(flat, outer.a0, outer.a1, outer.b0, outer.b1, 0);
        if (!rect) continue;
        const y0 = Math.max(sec.y0, grid.stations[s0 + rect.a0]! - SY);
        const y1 = Math.min(sec.y1, grid.stations[s0 + rect.a1]! + SY);
        const z0 = grid.heights[h0 + rect.b0]! - SZ;
        const z1 = Math.min(sec.z1, grid.heights[h0 + rect.b1]! + SZ);
        if (y1 - y0 < FIELD_MIN_W || z1 - z0 < FIELD_MIN_H) continue;
        out.push({ side: sec.side, y0: r1(y0), y1: r1(y1), z0: r1(z0), z1: r1(z1), r: 80, detected: true });
      }
  }
  return out.sort((a, b) => (a.side === b.side ? a.y0 - b.y0 : a.side === "left" ? -1 : 1));
}

/** Trims the bounding box of a region edge by edge until every cell (except the round corners) is recessed. */
function shrinkToRecess(rec: boolean[][], a0: number, a1: number, b0: number, b1: number, corner = 2): { a0: number; a1: number; b0: number; b1: number } | null {
  const bad = (a: number, b: number, r: { a0: number; a1: number; b0: number; b1: number }) => {
    const ea = Math.min(a - r.a0, r.a1 - a);
    const eb = Math.min(b - r.b0, r.b1 - b);
    if (ea + eb < corner) return false; // round stamped corner
    return !rec[a]![b];
  };
  const r = { a0, a1, b0, b1 };
  for (let guard = 0; guard < 400; guard++) {
    if (r.a1 - r.a0 < 2 || r.b1 - r.b0 < 2) return null;
    const share = (cells: [number, number][]) => cells.filter(([a, b]) => bad(a, b, r)).length / cells.length;
    const edge = (fixed: "a0" | "a1" | "b0" | "b1"): [number, number][] => {
      const out: [number, number][] = [];
      if (fixed === "a0" || fixed === "a1") for (let b = r.b0; b <= r.b1; b++) out.push([r[fixed], b]);
      else for (let a = r.a0; a <= r.a1; a++) out.push([a, r[fixed]]);
      return out;
    };
    const scores = (["a0", "a1", "b0", "b1"] as const).map((k) => [k, share(edge(k))] as const);
    let anyBad = false;
    for (let a = r.a0; a <= r.a1 && !anyBad; a++) for (let b = r.b0; b <= r.b1 && !anyBad; b++) if (bad(a, b, r)) anyBad = true;
    if (!anyBad) return r;
    const [k] = scores.reduce((x, y) => (y[1] > x[1] ? y : x));
    if (k === "a0") r.a0 += 1;
    else if (k === "a1") r.a1 -= 1;
    else if (k === "b0") r.b0 += 1;
    else r.b1 -= 1;
  }
  return null;
}

function tileSection(section: WallSection, exclude: WallRect[], inner: WallSurface["inner"], grid: Grid, opts: TileOptions): LiningPiece[] {
  const tol = opts.tol ?? 12;
  const maxLength = opts.maxLength ?? 1400;
  const minSize = opts.minSize ?? 15;
  const { side } = section;
  const ex = exclude
    .map((e) => ({ y0: Math.max(section.y0, e.y0), y1: Math.min(section.y1, e.y1), z0: Math.max(section.z0, e.z0), z1: Math.min(section.z1, e.z1) }))
    .filter((e) => e.y1 - e.y0 > 0.5 && e.z1 - e.z0 > 0.5);
  // breaks: section and exclusion edges (exact), plus sample cell edges where the wall may step
  const breaks = (lo: number, hi: number, own: number[], axis: number[], half: number) => {
    const fixed = own.filter((v) => v > lo + 0.5 && v < hi - 0.5);
    const near = (v: number) => v - lo < minSize || hi - v < minSize || fixed.some((f) => Math.abs(f - v) < minSize);
    const grid = axis.flatMap((v) => [v - half, v + half]).filter((v, i, all) => v > lo && v < hi && !near(v) && all.indexOf(v) === i);
    const step = opts.step ?? 1;
    const coarse = grid.filter((_, i) => i % step === 0);
    return [...new Set([lo, ...fixed, ...coarse, hi])].sort((a, b) => a - b);
  };
  const ys = breaks(section.y0, section.y1, ex.flatMap((e) => [e.y0, e.y1]), grid.stations, SY);
  const zs = breaks(section.z0, section.z1, ex.flatMap((e) => [e.z0, e.z1]), grid.heights, SZ);
  // cell values (null = excluded or no wall)
  const cell: (number | null)[][] = [];
  for (let k = 0; k + 1 < zs.length; k++) {
    const row: (number | null)[] = [];
    for (let j = 0; j + 1 < ys.length; j++) {
      const r = { y0: ys[j]!, y1: ys[j + 1]!, z0: zs[k]!, z1: zs[k + 1]! };
      const cy = (r.y0 + r.y1) / 2;
      const cz = (r.z0 + r.z1) / 2;
      const hit = ex.some((e) => cy > e.y0 && cy < e.y1 && cz > e.z0 && cz < e.z1);
      row.push(hit ? null : inner(side, r));
    }
    cell.push(row);
  }
  // merge along the length within each row, then rows with the same span upwards
  type Run = { y0: number; y1: number; z0: number; z1: number; x: number; xMax: number };
  const done: Run[] = [];
  let open: Run[] = [];
  for (let k = 0; k < cell.length; k++) {
    const runs: Run[] = [];
    let run: Run | null = null;
    cell[k]!.forEach((x, j) => {
      if (x === null) {
        run = null;
        return;
      }
      const y1 = ys[j + 1]!;
      if (run && Math.max(run.xMax, x) - Math.min(run.x, x) <= tol && y1 - run.y0 <= maxLength) {
        run.y1 = y1;
        run.x = Math.min(run.x, x);
        run.xMax = Math.max(run.xMax, x);
        return;
      }
      run = { y0: ys[j]!, y1, z0: zs[k]!, z1: zs[k + 1]!, x, xMax: x };
      runs.push(run);
    });
    const next: Run[] = [];
    for (const r of runs) {
      const prev = open.find((o) => Math.abs(o.y0 - r.y0) < 0.01 && Math.abs(o.y1 - r.y1) < 0.01 && Math.max(o.xMax, r.xMax) - Math.min(o.x, r.x) <= tol);
      if (prev) {
        prev.z1 = r.z1;
        prev.x = Math.min(prev.x, r.x);
        prev.xMax = Math.max(prev.xMax, r.xMax);
        next.push(prev);
        open = open.filter((o) => o !== prev);
      } else next.push(r);
    }
    done.push(...open);
    open = next;
  }
  done.push(...open);
  return done
    .filter((r) => r.y1 - r.y0 >= 10 && r.z1 - r.z0 >= 10)
    .sort((a, b) => a.y0 - b.y0 || a.z0 - b.z0)
    .map((r) => ({ side, y0: r1(r.y0), y1: r1(r.y1), z0: r1(r.z0), z1: r1(r.z1), x: r.x }));
}
