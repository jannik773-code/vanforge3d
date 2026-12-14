import type { VehicleGeometry } from "../vehicle/geometry";
import type { ResolvedMeasurement } from "../vehicle/types";
import type { Material, PanelCut, PanelCutPoint, Project } from "./model";

/**
 * Wandverkleidung als einzelne Zuschnittplatten (statt einer durchgehenden Schicht):
 *  - "fields": je geprägtem Blechfeld der Seitenwände eine Platte mit runden Ecken, die genau ins Feld passt
 *  - "full":   ganze Seitenwand, an den Säulen gestoßen, mit Ausklinkung über dem Radkasten; Schiebetür bleibt frei
 * Ergebnis in Fahrzeugkoordinaten; Platten stehen an der Wand (Stärke X), Ebene u = Y, v = Z.
 */

export type CladdingMode = "fields" | "full";

export interface CladdingPanel {
  name: string;
  side: "left" | "right";
  /** Lage der Bezugsecke (kleinstes X/Y/Z) */
  x: number;
  y: number;
  z: number;
  /** Länge entlang Y, Höhe entlang Z */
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
  /** breites Feld mit senkrechter Mittelsicke (zwei Teilfelder) */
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
  d0: number;
  d1: number;
  dH: number;
  floorZ: number;
  wallT: number;
  archT: number;
  pillarsY: number[];
}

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
    d0,
    d1: side ? d0 + side.size.y : L,
    dH: side ? side.size.z : zTaper,
    floorZ: geometry.usable.finishedFloorZ,
    wallT: geometry.usable.wallBuildUp,
    archT: archLayer ? archLayer.size.x : 0,
    // Säulen (Hutprofile) in den Seitenwänden – zwischen ihnen liegen die geprägten Wandfelder
    pillarsY: [Math.min(d0 - 50, L * 0.38), L * 0.66, L - 60].filter((y) => y > 200),
  };
}

/** Geprägte Blechfelder der Seitenwände (gleiche Annahme wie die Innenraum-Darstellung; GESCHÄTZT, bitte messen). */
export function wallFields(geometry: VehicleGeometry, measurements: Map<string, ResolvedMeasurement>): WallField[] {
  const f = frame(geometry, measurements);
  const bounds = [f.rDepth + 10, ...f.pillarsY, f.L];
  const out: WallField[] = [];
  for (const side of ["left", "right"] as const) {
    bounds.slice(0, -1).forEach((b, i) => {
      const y0 = b + 70;
      const y1 = bounds[i + 1]! - 70;
      if (y1 - y0 < 220) return;
      // rechts: nur hinter der Schiebetür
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

/** Platte mit Ausklinkung unten (Radkasten) zwischen ya und yb bis zur Höhe nh (absolute Werte) */
function notchedCut(ys: number, ye: number, z0: number, z1: number, ya: number, yb: number, nh: number): PanelCut | null {
  const w = ye - ys;
  const h = z1 - z0;
  const a = Math.max(0, ya - ys);
  const b = Math.min(w, yb - ys);
  const nv = nh - z0;
  if (b <= a || nv <= 0) return null;
  const pts: PanelCutPoint[] = [];
  if (a > 0.5) pts.push({ u: 0, v: 0 }, { u: r1(a), v: 0 }, { u: r1(a), v: r1(nv) });
  else pts.push({ u: 0, v: r1(nv) });
  if (b < w - 0.5) pts.push({ u: r1(b), v: r1(nv) }, { u: r1(b), v: 0 }, { u: r1(w), v: 0 });
  else pts.push({ u: r1(w), v: r1(nv) });
  pts.push({ u: r1(w), v: r1(h) }, { u: 0, v: r1(h) });
  return { outline: pts };
}

/**
 * @param behind zusätzlicher Wandabstand je Seite, z. B. für schon aufgeklebte Armaflex-Stücke (Verkleidung kommt davor)
 */
export function buildWallCladding(geometry: VehicleGeometry, measurements: Map<string, ResolvedMeasurement>, mode: CladdingMode, thickness: number, inset = 5, behind: { left: number; right: number } = { left: 0, right: 0 }): CladdingPanel[] {
  const f = frame(geometry, measurements);
  const xOf = (side: "left" | "right") => (side === "left" ? -f.hw + f.wallT + behind.left : f.hw - f.wallT - behind.right - thickness);
  const out: CladdingPanel[] = [];
  if (mode === "fields") {
    const count = { left: 0, right: 0 };
    const bead = 22; // halbe Breite der Mittelsicke
    for (const fl of wallFields(geometry, measurements)) {
      const h = r1(fl.z1 - fl.z0 - 2 * inset);
      const r = Math.max(0, fl.r - inset);
      const cy = (fl.y0 + fl.y1) / 2;
      // geteiltes Feld: zwei Platten, außen rund, an der Sicke gerade
      const parts: { y0: number; y1: number; rl: number; rr: number }[] = fl.split
        ? [
            { y0: fl.y0 + inset, y1: cy - bead, rl: r, rr: 0 },
            { y0: cy + bead, y1: fl.y1 - inset, rl: 0, rr: r },
          ]
        : [{ y0: fl.y0 + inset, y1: fl.y1 - inset, rl: r, rr: r }];
      for (const p of parts) {
        const w = r1(p.y1 - p.y0);
        count[fl.side] += 1;
        const pt = (u: number, v: number, rr: number) => (rr > 0 ? { u, v, r: rr } : { u, v });
        out.push({
          name: `Wandfeld ${fl.side === "left" ? "links" : "rechts"} ${count[fl.side]}`,
          side: fl.side,
          x: xOf(fl.side),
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
  const z0 = f.floorZ;
  const z1 = f.zTaper;
  const gap = 10;
  const na = f.ay0 - f.archT - gap;
  const nb = f.ay1 + f.archT + gap;
  const nh = f.aH + f.archT + gap;
  for (const side of ["left", "right"] as const) {
    const end = side === "left" ? f.L - 20 : Math.min(f.L - 20, f.d0);
    const joints = [f.rDepth, ...f.pillarsY.filter((y) => y > f.rDepth + 100 && y < end - 100), end];
    let k = 0;
    const label = side === "left" ? "links" : "rechts";
    for (let i = 0; i + 1 < joints.length; i++) {
      const ys = joints[i]!;
      const ye = joints[i + 1]!;
      if (ye - ys < 100) continue;
      k += 1;
      const cut = ye > na && ys < nb ? notchedCut(ys, ye, z0, z1, na, nb, nh) : null;
      out.push({ name: `Wandverkleidung ${label} ${k}`, side, x: xOf(side), y: r1(ys), z: r1(z0), w: r1(ye - ys), h: r1(z1 - z0), ...(cut ? { cut } : {}) });
    }
    if (side === "right") {
      // über der Schiebetür und davor
      if (z1 - f.dH > 40) out.push({ name: "Wandverkleidung rechts über Schiebetür", side, x: xOf(side), y: r1(f.d0), z: r1(f.dH), w: r1(f.d1 - f.d0), h: r1(z1 - f.dH) });
      if (f.L - 20 - f.d1 > 100) out.push({ name: "Wandverkleidung rechts vor Schiebetür", side, x: xOf(side), y: r1(f.d1), z: r1(z0), w: r1(f.L - 20 - f.d1), h: r1(z1 - z0) });
    }
  }
  return out;
}

/** Material/Stärke für Verkleidungsplatten: vorhandene Holz-Wandschicht, sonst Pappelsperrholz 4 mm */
export function claddingMaterial(project: Project): { materialId: string; thickness: number } {
  const mats = new Map<string, Material>(project.materials.map((m) => [m.id, m]));
  const layer = project.layers.find((l) => l.zone === "wall" && mats.get(l.materialId)?.kind === "wood");
  if (layer) return { materialId: layer.materialId, thickness: layer.thickness };
  return { materialId: mats.has("poplar") ? "poplar" : project.materials[0]?.id ?? "birch", thickness: 4 };
}

/** Stärke der schon an die Seitenwände geklebten Teile (z. B. Armaflex), damit die Verkleidung davor sitzt */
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
