import { minCeiling } from "../vehicle/contour";
import type { VehicleGeometry } from "../vehicle/geometry";
import type { Axis, PartNode, Vec3 } from "./model";
import { tr } from "./i18n";

/**
 * „Festkleben“: Ein Zuschnitt (z. B. Armaflex-Stück, Verkleidungsplatte) liegt flächig am Blech an.
 * Die Plattenebene wird an die Fläche gelegt, die Lage auf der Fläche bleibt erhalten.
 */
export type GlueSurface = "wallLeft" | "wallRight" | "roof" | "floor";

export const GLUE_LABEL: Record<GlueSurface, string> = { wallLeft: tr("Wand links"), wallRight: tr("Wand rechts"), roof: tr("Dach (von unten)"), floor: tr("Boden") };

const SURFACE_AXIS: Record<GlueSurface, Axis> = { wallLeft: "x", wallRight: "x", roof: "z", floor: "z" };

/** Underside of the roof over a footprint: a glued piece may not reach into the curve or a bow */
function roofOver(g: VehicleGeometry, x0: number, x1: number, y0: number, y1: number): number {
  if (g.contour) return minCeiling(g.contour, x0, x1, y0, y1) ?? g.dims.H;
  return g.dims.roofEdgeZ < g.dims.H ? Math.min(g.roof(x0), g.roof(x1)) : g.dims.H;
}

/** Lage der Blechfläche (innen) */
export function surfacePlane(geometry: VehicleGeometry, s: GlueSurface): number {
  const { W, H } = geometry.dims;
  return s === "wallLeft" ? -W / 2 : s === "wallRight" ? W / 2 : s === "roof" ? H : 0;
}

/** Nächstgelegene Fläche zu einem Punkt (z. B. Ablegepunkt aus der Bibliothek) */
export function nearestSurface(geometry: VehicleGeometry, p: Vec3): GlueSurface {
  const { W, H } = geometry.dims;
  const d: [GlueSurface, number][] = [
    ["wallLeft", Math.abs(p.x + W / 2)],
    ["wallRight", Math.abs(W / 2 - p.x)],
    ["roof", Math.abs(H - p.z)],
    ["floor", Math.abs(p.z)],
  ];
  return d.sort((a, b) => a[1] - b[1])[0]![0];
}

/**
 * Legt ein Teil (ohne Drehung, oberste Ebene) an die Fläche: Stärkenachse senkrecht zur Fläche.
 * Wechselt dabei die Stärkenachse, werden die Plattenmaße so übernommen, dass die Plattenebene gleich bleibt
 * (Länge entlang Y bleibt Länge entlang Y). Ein vorhandener Zuschnitt bleibt nur bei gleicher Stärkenachse.
 */
export function glueToSurface(n: PartNode, geometry: VehicleGeometry, s: GlueSurface): void {
  const axis = SURFACE_AXIS[s];
  if (n.thicknessAxis !== axis) {
    const t = n.size[n.thicknessAxis];
    // vorherige Plattenmaße: (u, v) -> neue Ebene
    const dims = (["x", "y", "z"] as Axis[]).filter((a) => a !== n.thicknessAxis).map((a) => ({ a, v: n.size[a] }));
    const alongY = dims.find((d) => d.a === "y")?.v ?? Math.max(...dims.map((d) => d.v));
    const other = dims.find((d) => d.a !== "y")?.v ?? Math.min(...dims.map((d) => d.v));
    if (axis === "x") n.size = { x: t, y: alongY, z: other };
    else n.size = { x: other, y: alongY, z: t };
    n.thicknessAxis = axis;
    delete n.cut;
  }
  n.transform.rotation = { x: 0, y: 0, z: 0 };
  const plane = surfacePlane(geometry, s);
  const t = n.size[axis];
  const p = { ...n.transform.position };
  if (s === "wallLeft") p.x = plane;
  else if (s === "wallRight") p.x = plane - t;
  else if (s === "roof") p.z = plane - t;
  else p.z = plane;
  // auf der Fläche halten: nicht über Boden/Dach bzw. Wände hinaus
  const { W, H, L } = geometry.dims;
  if (axis === "x") {
    // senkrechte Wand reicht bis zum Dacheinzug
    const zTop = geometry.solids.find((x) => x.id === "wall-left")?.size.z ?? H;
    p.z = Math.min(Math.max(p.z, 0), Math.max(0, zTop - n.size.z));
  } else {
    const half = s === "roof" ? (geometry.dims.roofW ?? W) / 2 : W / 2;
    p.x = Math.min(Math.max(p.x, -half), half - n.size.x);
  }
  p.y = Math.min(Math.max(p.y, 0), Math.max(0, L - n.size.y));
  if (s === "roof") p.z = roofOver(geometry, p.x, p.x + n.size.x, p.y, p.y + n.size.y) - t;
  n.transform.position = p;
  n.mount = "body";
}
