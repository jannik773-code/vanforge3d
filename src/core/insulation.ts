import type { VehicleGeometry } from "../vehicle/geometry";
import type { Project } from "./model";
import { cutAreaMm2, effectiveCut } from "./panelCut";
import { isActiveInMode, projectMode } from "./modes";
import { indexNodes } from "./transforms";

/** Armaflex-Verbrauch je Stärke: aufgeklebte Zuschnitte (Nettofläche) + Dämmschichten aus dem Ausbau-Reiter. */
export interface ArmaflexRow {
  thickness: number;
  piecesM2: number;
  pieces: number;
  layersM2: number;
  totalM2: number;
}

export const isArmaflex = (materialId: string | undefined) => !!materialId && materialId.startsWith("armaflex");

export function armaflexUsage(project: Project, geometry: VehicleGeometry | null): { rows: ArmaflexRow[]; totalM2: number } {
  const by = new Map<number, ArmaflexRow>();
  const row = (t: number) => {
    const k = Math.round(t * 10) / 10;
    let r = by.get(k);
    if (!r) by.set(k, (r = { thickness: k, piecesM2: 0, pieces: 0, layersM2: 0, totalM2: 0 }));
    return r;
  };
  const index = indexNodes(project.nodes);
  const mode = projectMode(project);
  for (const n of project.nodes) {
    if (n.type !== "part" || !isArmaflex(n.materialId) || n.productId) continue;
    if (!isActiveInMode(n, index, mode)) continue;
    const r = row(n.size[n.thicknessAxis]);
    r.piecesM2 += cutAreaMm2(effectiveCut(n)) / 1e6;
    r.pieces += 1;
  }
  if (geometry) {
    const layers = new Map(project.layers.map((l) => [l.id, l]));
    const { W, Wa } = geometry.dims;
    for (const s of geometry.solids) {
      if (!s.layerId || s.proxy || s.layerPart === "batten") continue;
      const l = layers.get(s.layerId);
      if (!l) continue;
      const mat = s.layerUpper ? l.upperMaterialId ?? l.materialId : l.materialId;
      if (!isArmaflex(mat)) continue;
      const d = [s.size.x, s.size.y, s.size.z].sort((a, b) => b - a);
      // Radkasten: Seite + Oberseite des Buckels
      const area = s.id.startsWith("layer-arch") ? s.size.y * s.size.z + (s.size.y * (W - Wa)) / 2 : d[0]! * d[1]!;
      row(l.thickness).layersM2 += area / 1e6;
    }
  }
  const rows = [...by.values()].map((r) => ({ ...r, totalM2: r.piecesM2 + r.layersM2 })).sort((a, b) => a.thickness - b.thickness);
  return { rows, totalM2: rows.reduce((s, r) => s + r.totalM2, 0) };
}
