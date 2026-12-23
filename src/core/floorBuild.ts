import type { BuildLayer, Material, Project } from "./model";
import { DEFAULT_BATTENS } from "../vehicle/geometry";
import { sweepWidth, type Sweep } from "../vehicle/roof";
import { tr } from "./i18n";

/**
 * Bodenaufbau wie in echten Ausbauten: Die Bodenplatte liegt nicht massiv auf einem Klotz,
 * sondern auf einer Unterkonstruktion aus einzelnen Latten mit Armaflex dazwischen.
 */

const isWood = (m: Material | undefined) => m?.kind === "wood";
const isInsulation = (m: Material | undefined) => m?.kind === "foam" && m.id !== "alubutyl";

export function battenLabel(thickness: number, width: number, insulationName: string): string {
  return tr("Unterkonstruktion: Latten {0} × {1} mm + {2} dazwischen", Math.round(thickness), Math.round(width), insulationName);
}

/** Keeps the generated name of a substructure in step with its thickness, batten width and insulation. */
export function relabelBattens(l: BuildLayer, materials: Material[]): void {
  if (!/^(Unterkonstruktion|Substructure)/.test(l.label)) return;
  const name = shortName(materials.find((m) => m.id === l.materialId));
  l.label = l.battens ? battenLabel(l.thickness, l.battens.width, name) : tr("Dämmung");
}

function shortName(m: Material | undefined): string {
  if (!m) return tr("Dämmung");
  return m.name.replace(/\s*\(.*\)\s*$/, "");
}

/**
 * Sorgt dafür, dass eine aktive Holz-Bodenplatte auf einer Lattung liegt. Ändert den Entwurf direkt
 * und liefert einen Hinweistext, wenn etwas ergänzt wurde (sonst null).
 */
export function ensureFloorSupport(d: Project): string | null {
  const mats = new Map(d.materials.map((m) => [m.id, m]));
  const floor = d.layers.map((l, i) => ({ l, i })).filter((x) => x.l.zone === "floor");
  const plate = floor.find((x) => x.l.enabled && x.l.thickness > 0 && !x.l.battens && isWood(mats.get(x.l.materialId)));
  if (!plate) return null;
  const below = floor.filter((x) => x.i < plate.i);
  // schon eine aktive Lattung darunter – oder bewusst ohne Lattung gewählt
  if (below.some((x) => x.l.enabled && (x.l.battens || x.l.battens === null))) return null;
  // ausgeschaltete Lattung vorhanden: einschalten
  const off = below.find((x) => !x.l.enabled && x.l.battens);
  if (off) {
    off.l.enabled = true;
    off.l.visible = true;
    return tr("{0} eingeschaltet – die Bodenplatte liegt jetzt darauf.", tr(off.l.label));
  }
  // aktive Dämmung direkt darunter: Latten in die Dämmebene setzen
  const ins = [...below].reverse().find((x) => x.l.enabled && x.l.battens === undefined && isInsulation(mats.get(x.l.materialId)));
  if (ins) {
    ins.l.battens = { ...DEFAULT_BATTENS };
    ins.l.label = battenLabel(ins.l.thickness, DEFAULT_BATTENS.width, shortName(mats.get(ins.l.materialId)));
    return tr("Unterkonstruktion ergänzt: Latten {0} × {1} mm mit Dämmung dazwischen.", Math.round(ins.l.thickness), DEFAULT_BATTENS.width);
  }
  // nichts darunter: Lattung mit Armaflex neu einfügen
  const matId = mats.has("armaflex") ? "armaflex" : "foam";
  const layer: BuildLayer = {
    id: uniqueId(d, "subfloor"),
    label: battenLabel(20, DEFAULT_BATTENS.width, shortName(mats.get(matId))),
    zone: "floor",
    thickness: 20,
    materialId: matId,
    enabled: true,
    visible: true,
    battens: { ...DEFAULT_BATTENS },
  };
  d.layers.splice(plate.i, 0, layer);
  return tr("Unterkonstruktion ergänzt: Latten 20 × 40 mm, Armaflex dazwischen – die Bodenplatte liegt darauf (fertiger Boden 20 mm höher).");
}

function uniqueId(d: Project, base: string): string {
  let id = base;
  let k = 2;
  while (d.layers.some((l) => l.id === id)) id = `${base}-${k++}`;
  return id;
}

/**
 * Ältere Projekte: Dämmung (oder alte „Bodenunterkonstruktion“ aus Schaum) direkt unter einer Holz-Bodenplatte
 * wird zur Lattung mit Dämmung dazwischen – gleiche Stärke, der fertige Boden bleibt gleich hoch.
 * Nur Schichten ohne Angabe (battens undefined); bewusst abgeschaltete Lattung (null) bleibt.
 */
export function migrateFloorBattens(p: Project): Project {
  const mats = new Map(p.materials.map((m) => [m.id, m]));
  const floor = p.layers.filter((l) => l.zone === "floor");
  if (floor.some((l) => l.battens)) return p;
  let changed = false;
  const layers = p.layers.map((l) => ({ ...l }));
  const fl = layers.filter((l) => l.zone === "floor");
  // alte Standardschicht (Schaumstoff „Bodenunterkonstruktion“)
  for (const l of fl)
    if (l.id === "subfloor" && l.battens === undefined && l.label === "Bodenunterkonstruktion") {
      l.battens = { ...DEFAULT_BATTENS };
      if (l.materialId === "foam" && mats.has("armaflex")) l.materialId = "armaflex";
      l.label = battenLabel(l.thickness, DEFAULT_BATTENS.width, shortName(mats.get(l.materialId)));
      changed = true;
    }
  if (!changed) {
    const plateIdx = fl.findIndex((l) => l.enabled && isWood(mats.get(l.materialId)));
    if (plateIdx > 0) {
      const ins = fl.slice(0, plateIdx).reverse().find((l) => l.enabled && l.battens === undefined && isInsulation(mats.get(l.materialId)) && l.thickness >= 8);
      if (ins) {
        ins.battens = { ...DEFAULT_BATTENS };
        ins.label = battenLabel(ins.thickness, DEFAULT_BATTENS.width, shortName(mats.get(ins.materialId)));
        changed = true;
      }
    }
  }
  return changed ? { ...p, layers } : p;
}

export interface BattenCut {
  layerLabel: string;
  materialName: string;
  thickness: number;
  width: number;
  zone: "floor" | "ceiling";
  /** Zuschnittlängen in mm (eine je Latte) */
  lengths: number[];
  totalM: number;
}

/** Cut list of the floor and ceiling battens from the vehicle geometry. */
export function battenCuts(project: Project, solids: { layerId?: string; layerPart?: string; size: { x: number; y: number; z: number }; sweep?: Sweep }[]): BattenCut[] {
  const mats = new Map(project.materials.map((m) => [m.id, m]));
  const out: BattenCut[] = [];
  for (const l of project.layers) {
    if (!l.enabled || (l.zone !== "floor" && l.zone !== "ceiling") || !l.battens) continue;
    const lengths = solids
      .filter((s) => s.layerId === l.id && s.layerPart === "batten")
      .map((s) => Math.round(Math.max(s.sweep ? sweepWidth(s.sweep) : s.size.x, s.size.y)))
      .sort((a, b) => b - a);
    if (!lengths.length) continue;
    out.push({ zone: l.zone, layerLabel: l.label, materialName: mats.get(l.battens.materialId)?.name ?? l.battens.materialId, thickness: l.thickness, width: l.battens.width, lengths, totalM: lengths.reduce((s, v) => s + v, 0) / 1000 });
  }
  return out;
}
