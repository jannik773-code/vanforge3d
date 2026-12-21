import { referenceContour } from "../vehicle/contour";
import type { VehicleGeometry } from "../vehicle/geometry";
import type { ResolvedMeasurement } from "../vehicle/types";
import type { Material, PanelCut, Project } from "./model";
import { buildWallSurface, type WallSurface } from "./wallSurface";

/**
 * Wall lining as individual cut panels (instead of one continuous layer), fitted to the wall surface (wallSurface.ts):
 *  - "fields": one panel with round corners per stamped recess of the side walls
 *  - "full":   flat sheets over the whole side wall, notched around the wheel arch; the sliding door stays free
 * Result in vehicle coordinates; panels stand at the wall (thickness along X), plane u = Y, v = Z.
 */

export type CladdingMode = "fields" | "full";

export interface CladdingPanel {
  name: string;
  side: "left" | "right";
  /** reference corner (smallest X/Y/Z) */
  x: number;
  y: number;
  z: number;
  /** length along Y, height along Z */
  w: number;
  h: number;
  cut?: PanelCut;
}

export interface WallField {
  side: "left" | "right";
  y0: number;
  y1: number;
  z0: number;
  z1: number;
  r: number;
  /** wide field with a vertical centre bead (two halves) */
  split: boolean;
}

interface WallFrame {
  hw: number;
  L: number;
  zTaper: number;
  rDepth: number;
  ay0: number;
  ay1: number;
  aH: number;
  /** top of the wheel arch (z) */
  aTop: number;
  d0: number;
  d1: number;
  dH: number;
  floorZ: number;
  wallT: number;
  archT: number;
  pillarsY: number[];
}

/** Estimated pillar positions (hat profiles) along the side wall; shared with the interior rendering. */
export const wallPillars = (length: number, doorStart: number): number[] => [Math.min(doorStart - 50, length * 0.38), length * 0.66, length - 60].filter((y) => y > 200);

function frame(geometry: VehicleGeometry, measurements: Map<string, ResolvedMeasurement>): WallFrame {
  const { W, H, L } = geometry.dims;
  const v = (id: string, fb: number) => measurements.get(id)?.value ?? fb;
  const sol = (id: string) => geometry.solids.find((s) => s.id === id);
  const arch = sol("arch-left");
  const side = sol("opening-side");
  const zTaper = Math.min(v("body.wallTaperStartZ", 950), H - 1);
  const d0 = side ? side.matrix.elements[13]! : L;
  const ay0 = arch ? arch.matrix.elements[13]! : 600;
  const archLayer = geometry.solids.find((s) => s.id === "layer-arch-L");
  return {
    hw: W / 2,
    L,
    zTaper,
    rDepth: v("door.rearPillarDepth", 60),
    ay0,
    ay1: arch ? ay0 + arch.size.y : 1450,
    aH: arch ? arch.size.z : 260,
    aTop: arch ? arch.matrix.elements[14]! + arch.size.z : 260,
    d0,
    d1: side ? d0 + side.size.y : L,
    dH: side ? side.size.z : zTaper,
    floorZ: geometry.usable.finishedFloorZ,
    wallT: geometry.usable.wallBuildUp,
    archT: archLayer ? archLayer.size.x : 0,
    // pillars (hat profiles) in the side walls; the stamped fields lie between them
    pillarsY: wallPillars(L, d0),
  };
}

/** Estimated stamped fields of a flat side wall (same assumption as the interior display; ESTIMATED, please measure). */
export function wallFields(geometry: VehicleGeometry, measurements: Map<string, ResolvedMeasurement>): WallField[] {
  const f = frame(geometry, measurements);
  const bounds = [f.rDepth + 10, ...f.pillarsY, f.L];
  const out: WallField[] = [];
  for (const side of ["left", "right"] as const) {
    bounds.slice(0, -1).forEach((b, i) => {
      const y0 = b + 70;
      const y1 = bounds[i + 1]! - 70;
      if (y1 - y0 < 220) return;
      // right: only behind the sliding door
      if (side === "right" && y1 > f.d0 && y0 < f.L) return;
      const z0 = Math.max(380, f.aH + 120);
      const z1 = f.zTaper - 90;
      if (z1 - z0 < 100) return;
      out.push({ side, y0, y1, z0, z1, r: 80, split: y1 - y0 > 400 });
    });
  }
  return out;
}

const r1 = (v: number) => Math.round(v * 10) / 10;

/** Wall surface of the project's vehicle: its body contour where one exists, otherwise the flat nominal wall. */
export function wallSurfaceFor(project: Pick<Project, "vehicle"> | null, geometry: VehicleGeometry, measurements: Map<string, ResolvedMeasurement>): WallSurface {
  const contour = geometry.contour ?? (project ? referenceContour(project.vehicle, measurements) : null) ?? undefined;
  return buildWallSurface({
    geometry,
    measurements,
    contour,
    estimatedFields: () => wallFields(geometry, measurements).map((f) => ({ side: f.side, y0: f.y0, y1: f.y1, z0: f.z0, z1: f.z1, r: f.r, detected: false, split: f.split })),
  });
}

/**
 * Wall lining as cut panels fitted to the wall surface. "fields": one panel per recess; "full": flat sheets that rest
 * on the innermost steel, split where the wall steps (roof taper) and notched around the wheel arch.
 * @param behind extra distance from the wall per side, e.g. for Armaflex already glued on (the lining goes in front)
 */
export function buildWallCladding(
  geometry: VehicleGeometry,
  measurements: Map<string, ResolvedMeasurement>,
  mode: CladdingMode,
  thickness: number,
  inset = 5,
  behind: { left: number; right: number } = { left: 0, right: 0 },
  surface: WallSurface = wallSurfaceFor(null, geometry, measurements),
): CladdingPanel[] {
  const f = frame(geometry, measurements);
  const xOf = (side: "left" | "right", X: number) => r1(side === "left" ? -X + behind.left : X - behind.right - thickness);
  const out: CladdingPanel[] = [];
  if (mode === "fields") {
    const count = { left: 0, right: 0 };
    const bead = 22; // half width of the vertical centre bead of an estimated wide field
    for (const fl of surface.fields) {
      const h = r1(fl.z1 - fl.z0 - 2 * inset);
      const r = Math.max(0, fl.r - inset);
      const cy = (fl.y0 + fl.y1) / 2;
      // estimated split field: two panels, round outside, straight at the bead; detected recesses get one panel
      const parts: { y0: number; y1: number; rl: number; rr: number }[] = fl.split
        ? [
            { y0: fl.y0 + inset, y1: cy - bead, rl: r, rr: 0 },
            { y0: cy + bead, y1: fl.y1 - inset, rl: 0, rr: r },
          ]
        : [{ y0: fl.y0 + inset, y1: fl.y1 - inset, rl: r, rr: r }];
      for (const p of parts) {
        const w = r1(p.y1 - p.y0);
        const X = surface.inner(fl.side, { y0: p.y0, y1: p.y1, z0: fl.z0 + inset, z1: fl.z1 - inset }, r);
        if (X === null) continue;
        count[fl.side] += 1;
        const pt = (u: number, v: number, rr: number) => (rr > 0 ? { u, v, r: rr } : { u, v });
        out.push({
          name: `Wandfeld ${fl.side === "left" ? "links" : "rechts"} ${count[fl.side]}`,
          side: fl.side,
          x: xOf(fl.side, X),
          y: r1(p.y0),
          z: r1(fl.z0 + inset),
          w,
          h,
          cut: { outline: [pt(0, 0, p.rl), pt(w, 0, p.rr), pt(w, h, p.rr), pt(0, h, p.rl)] },
        });
      }
    }
    return out;
  }
  const gap = 10;
  const notch = { y0: f.ay0 - f.archT - gap, y1: f.ay1 + f.archT + gap, z0: -1e6, z1: f.aTop + f.archT + gap };
  const count = { left: 0, right: 0 };
  for (const sec of surface.sections) {
    const label = sec.side === "left" ? "links" : "rechts";
    // sheets of 1250 mm (plywood format), flat: they rest on the innermost steel of their area
    for (const t of surface.tile(sec, [notch], { tol: 40, maxLength: 1250, minSize: 40 })) {
      count[sec.side] += 1;
      out.push({ name: `Wandverkleidung ${label} ${count[sec.side]}`, side: sec.side, x: xOf(sec.side, t.x), y: t.y0, z: t.z0, w: r1(t.y1 - t.y0), h: r1(t.z1 - t.z0) });
    }
  }
  return out;
}

/** Material and thickness for lining panels: an existing wooden wall layer, otherwise poplar plywood 4 mm */
export function claddingMaterial(project: Project): { materialId: string; thickness: number } {
  const mats = new Map<string, Material>(project.materials.map((m) => [m.id, m]));
  const layer = project.layers.find((l) => l.zone === "wall" && mats.get(l.materialId)?.kind === "wood");
  if (layer) return { materialId: layer.materialId, thickness: layer.thickness };
  return { materialId: mats.has("poplar") ? "poplar" : project.materials[0]?.id ?? "birch", thickness: 4 };
}

/** Thickness of parts already glued to the side walls (e.g. Armaflex), so that the lining goes in front of them */
export function gluedWallDepth(project: Project, geometry: VehicleGeometry): { left: number; right: number } {
  const hw = geometry.dims.W / 2;
  const out = { left: 0, right: 0 };
  for (const n of project.nodes) {
    if (n.type !== "part" || n.mount !== "body" || n.parentId !== null || n.thicknessAxis !== "x") continue;
    const x0 = n.transform.position.x;
    const t = n.size.x;
    if (Math.abs(x0 + hw) < 1) out.left = Math.max(out.left, t);
    else if (Math.abs(x0 + t - hw) < 1) out.right = Math.max(out.right, t);
  }
  return out;
}
