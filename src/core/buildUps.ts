import { DEFAULT_BATTENS } from "../vehicle/geometry";
import type { BuildUpSizes } from "../vehicle/types";
import { battenLabel } from "./floorBuild";
import { tr } from "./i18n";
import type { BuildLayer, Project } from "./model";
import { buildUpSizes, getDefinition, variantOf } from "../vehicle/resolve";
import { hasReferenceContour } from "../vehicle/contour";

/**
 * Build-ups per zone: named combinations of layers whose thicknesses come from the vehicle (`buildUp` in its data
 * file). They are only a starting point; every layer stays editable afterwards.
 */
export type Zone = BuildLayer["zone"];

export interface BuildUp {
  id: string;
  zone: Zone;
  label: string;
  hint: string;
  layers: (s: BuildUpSizes) => BuildLayer[];
}

const layer = (zone: Zone, id: string, label: string, thickness: number, materialId: string, extra: Partial<BuildLayer> = {}): BuildLayer => ({ id, label, zone, thickness, materialId, enabled: true, visible: true, ...extra });

const battens = (z: { battenWidth: number; battenSpacing: number }) => ({ width: z.battenWidth, spacing: z.battenSpacing, materialId: DEFAULT_BATTENS.materialId });

const subfloor = (s: BuildUpSizes) => layer("floor", "subfloor", battenLabel(s.floor.insulation, s.floor.battenWidth, "Armaflex"), s.floor.insulation, "armaflex", { battens: battens(s.floor) });
const floorboard = (s: BuildUpSizes) => layer("floor", "floorboard", tr("Bodenplatte"), s.floor.board, "poplar");
const vinyl = (s: BuildUpSizes) => layer("floor", "vinyl", tr("Vinylboden"), s.floor.cover, "vinyl");
const wallInsulation = (s: BuildUpSizes) => layer("wall", "ins-wall", tr("Dämmung Wand"), s.wall.insulation, "armaflex");
const wallLining = (s: BuildUpSizes) => layer("wall", "lining-wall", tr("Wandverkleidung"), s.wall.lining, "poplar");
const roofBattens = (s: BuildUpSizes) => layer("ceiling", "ceiling-sub", battenLabel(s.ceiling.insulation, s.ceiling.battenWidth, "Armaflex"), s.ceiling.insulation, "armaflex", { battens: battens(s.ceiling) });
const ceiling = (s: BuildUpSizes) => layer("ceiling", "ceiling", tr("Deckenverkleidung"), s.ceiling.lining, "poplar");

export const BUILD_UPS: BuildUp[] = [
  { id: "floor-battens", zone: "floor", label: tr("Platte auf Lattung + Armaflex"), hint: tr("Latten auf dem Blech, Dämmung dazwischen, Holzplatte und Belag darüber"), layers: (s) => [subfloor(s), floorboard(s), vinyl(s)] },
  { id: "floor-floating", zone: "floor", label: tr("Platte schwimmend auf Dämmung"), hint: tr("Dämmung vollflächig ohne Latten, Holzplatte und Belag darüber"), layers: (s) => [layer("floor", "ins-floor", tr("Dämmung Boden"), Math.min(10, s.floor.insulation), "foam", { battens: null }), floorboard(s), vinyl(s)] },
  { id: "wall-wood", zone: "wall", label: tr("Dämmung + Holzverkleidung"), hint: tr("Armaflex aufs Blech, dünnes Sperrholz davor"), layers: (s) => [wallInsulation(s), wallLining(s)] },
  { id: "wall-felt", zone: "wall", label: tr("Dämmung + Filz"), hint: tr("Armaflex aufs Blech, Filz direkt aufgeklebt – leicht und schmal"), layers: (s) => [wallInsulation(s), layer("wall", "lining-wall", tr("Wandfilz"), 3, "felt-light")] },
  { id: "ceiling-battens", zone: "ceiling", label: tr("Gebogene Decke auf Lattung + Armaflex"), hint: tr("Latten längs unter den Dachspriegeln, Armaflex dazwischen, dünne Platte in Dachform gebogen"), layers: (s) => [roofBattens(s), ceiling(s)] },
  { id: "ceiling-glued", zone: "ceiling", label: tr("Gebogene Decke auf geklebter Dämmung"), hint: tr("Armaflex vollflächig, dünne Platte in Dachform gebogen, ohne Latten"), layers: (s) => [layer("ceiling", "ins-roof", tr("Dämmung Dach"), s.ceiling.insulation, "armaflex"), ceiling(s)] },
  { id: "ceiling-felt", zone: "ceiling", label: tr("Dämmung + Filz am Dach"), hint: tr("Armaflex und Filz folgen dem Dach – größte Stehhöhe"), layers: (s) => [layer("ceiling", "ins-roof", tr("Dämmung Dach"), s.ceiling.insulation, "armaflex"), layer("ceiling", "ceiling", tr("Dachfilz"), 3, "felt-light")] },
  { id: "arch-felt", zone: "wheelarch", label: tr("Radkasten mit Filz"), hint: tr("Dämmvlies und Filz auf dem Radkasten"), layers: (s) => [layer("wheelarch", "arch-lining", tr("Radkastenverkleidung"), s.wheelarch.lining, "felt")] },
];

export const buildUpsFor = (zone: Zone): BuildUp[] => BUILD_UPS.filter((b) => b.zone === zone);

const DEFAULT_IDS = ["wall-wood", "floor-battens", "ceiling-battens", "arch-felt"];

/** Layers of a new project: the usual build-up of the vehicle, all switched off. */
export function defaultLayers(sizes: BuildUpSizes): BuildLayer[] {
  return DEFAULT_IDS.flatMap((id) => BUILD_UPS.find((b) => b.id === id)!.layers(sizes)).map((l) => ({ ...l, enabled: false }));
}

/** Replaces all layers of the zone by a build-up. The visible surface keeps the material the user already chose. */
export function applyBuildUp(d: Project, id: string, sizes: BuildUpSizes): void {
  const b = BUILD_UPS.find((x) => x.id === id);
  if (!b) return;
  const old = d.layers.filter((l) => l.zone === b.zone);
  const next = b.layers(sizes);
  const kind = (materialId: string) => d.materials.find((m) => m.id === materialId)?.kind;
  for (const l of next) {
    const prev = old.find((o) => o.id === l.id && o.enabled && !o.battens && !l.battens);
    if (prev && kind(prev.materialId) === kind(l.materialId)) Object.assign(l, { materialId: prev.materialId, thickness: prev.thickness, ...(prev.direction ? { direction: prev.direction } : {}) });
  }
  const at = d.layers.findIndex((l) => l.zone === b.zone);
  d.layers = d.layers.filter((l) => l.zone !== b.zone);
  const others = new Set(d.layers.map((l) => l.id));
  for (const l of next) l.id = freeId(others, l.id);
  d.layers.splice(at < 0 ? d.layers.length : Math.min(at, d.layers.length), 0, ...next);
}

function freeId(taken: Set<string>, base: string): string {
  let id = base;
  for (let k = 2; taken.has(id); k++) id = `${base}-${k}`;
  taken.add(id);
  return id;
}

/** Appends an empty layer to a zone (innermost position) and returns its id. */
export function addLayer(d: Project, zone: Zone): string {
  const m = d.materials.find((x) => x.id === (zone === "wheelarch" ? "felt" : "poplar")) ?? d.materials[0]!;
  const id = freeId(new Set(d.layers.map((l) => l.id)), `layer-${zone}`);
  d.layers.push(layer(zone, id, tr("Neue Schicht"), zone === "floor" ? 9 : 4, m.id));
  return id;
}

/** Swaps a layer with its neighbour in the same zone (dir -1 = towards the sheet metal). */
export function moveLayer(d: Project, id: string, dir: -1 | 1): void {
  const i = d.layers.findIndex((l) => l.id === id);
  if (i < 0) return;
  let j = i + dir;
  while (j >= 0 && j < d.layers.length && d.layers[j]!.zone !== d.layers[i]!.zone) j += dir;
  if (j < 0 || j >= d.layers.length) return;
  [d.layers[i], d.layers[j]] = [d.layers[j]!, d.layers[i]!];
}

/**
 * Older projects whose ceiling is built from flat slats: their insulation layers stay flat, because the slats were
 * placed under a flat build-up. All other ceilings follow the roof.
 */
export function migrateCeiling(p: Project): Project {
  if (!p.layers.some((l) => l.zone === "ceiling" && l.curved === undefined)) return p;
  if (!p.nodes.some((n) => n.type === "part" && /^Deckenlamelle/.test(n.name))) return p;
  return { ...p, layers: p.layers.map((l) => (l.zone === "ceiling" && l.curved === undefined ? { ...l, curved: false } : l)) };
}

/**
 * Changes the vehicle type or variant. Measured values belong to one vehicle type and are dropped with it. A build-up
 * nobody has touched is replaced by the suggestion for the new vehicle; anything else stays as the user built it.
 */
export function switchVehicle(d: Project, definitionId: string, variant?: string): void {
  const def = getDefinition(definitionId);
  const untouched = JSON.stringify(d.layers) === JSON.stringify(defaultLayers(buildUpSizes(d.vehicle)));
  const sameType = d.vehicle.definitionId === definitionId;
  const next: Project["vehicle"] = {
    ...d.vehicle,
    definitionId,
    definitionVersion: def.version,
    variant: variant ?? def.defaultVariant,
    overrides: sameType ? d.vehicle.overrides : {},
  };
  next.variant = variantOf(next).id;
  // Another type starts on its contour where it has one; within a type the chosen collision model stays
  if (!sameType) {
    if (hasReferenceContour(next)) next.bodyModel = "contour";
    else delete next.bodyModel;
  }
  d.vehicle = next;
  if (untouched) d.layers = defaultLayers(buildUpSizes(next));
}
