import { Vector3 } from "three";
import { solidVolume, type VehicleGeometry } from "../vehicle/geometry";
import type { ResolvedMeasurement } from "../vehicle/types";
import type { LoadItem, Material, PartNode, Project, WeightSettings } from "./model";
import { findProduct } from "./products";
import { areaFactor } from "./panelCut";
import { fastenerGrams, findFastener } from "./fasteners";
import { indexNodes, topLevelAncestor, worldMatrix } from "./transforms";
import { tr } from "./i18n";

/**
 * Gewicht und Achslasten.
 *
 * Hebelgesetz in Längsrichtung (Y, mm): Hinterachse bei Y = Radkastenmitte (arch.centerY, GESCHÄTZT),
 * Vorderachse = Hinterachse + Radstand (ext.wheelbase, BESTÄTIGT).
 * Ein Gewicht m bei Y verteilt sich: vorne m·(Y − Y_HA)/Radstand, hinten den Rest.
 * Leermasse G (EU) enthält bereits Fahrer (75 kg) und 90 % Kraftstoff.
 */

export interface WeightItem {
  label: string;
  kg: number;
  y: number;
  source: "einbau" | "schicht" | "beladung";
}

export interface AxleResult {
  kg: number;
  maxKg: number | null;
  pct: number | null;
  level: Level;
}

export type Level = "ok" | "warn" | "err" | "unknown";

export interface WeightResult {
  gvwKg: number | null;
  emptyKg: number | null;
  buildKg: number;
  layersKg: number;
  loadKg: number;
  totalKg: number | null;
  /** verbleibende Zuladung nach Ausbau und Beladung */
  remainingKg: number | null;
  /** Zuladung des leeren Fahrzeugs (F.2 − G) */
  payloadKg: number | null;
  payloadLevel: Level;
  front: AxleResult;
  rear: AxleResult;
  frontSharePct: number | null;
  wheelbase: number;
  rearAxleY: number;
  frontAxleY: number;
  emptyFrontEstimated: boolean;
  /** größte Einzelposten (Baugruppen, Schichten, Beladung) */
  items: WeightItem[];
  /** Mindestzuladung Wohnmobil 10·(n + L) kg (FZMO 740 / VO (EU) 1230/2012) */
  minPayloadKg: number;
  seats: number;
}

/**
 * Fallbacks. Axle limits come from the project (planning), then from the vehicle (`weight.axleFront/Rear`), and only
 * then from here. The empty axle split is an estimate until the van has been weighed.
 */
export const WEIGHT_DEFAULTS = {
  axleFrontMaxKg: 1200,
  axleRearMaxKg: 1400,
  /** Anteil Vorderachse am Leergewicht (Frontmotor, Frontantrieb) – GESCHÄTZT */
  emptyFrontShare: 0.6,
  seats: 3,
};

/** Positionen im Fahrzeugsystem: Sitzreihe vorne ca. 250 mm vor der Trennwandebene (GESCHÄTZT). */
export function defaultLoads(cargoLength = 2167): LoadItem[] {
  return [
    { id: "beifahrer", label: tr("Beifahrer (75 kg)"), kg: 75, y: cargoLength + 250, enabled: true },
    { id: "hund", label: tr("Hund"), kg: 30, y: Math.round(cargoLength * 0.78), enabled: false },
    { id: "gepaeck", label: tr("Kleidung, Bettzeug, Gepäck"), kg: 40, y: 900, enabled: true },
    { id: "kueche", label: tr("Lebensmittel, Geschirr, Kochzeug"), kg: 20, y: 300, enabled: true },
    { id: "zubehoer", label: tr("Campingstühle, Werkzeug, Kabeltrommel"), kg: 20, y: 200, enabled: true },
  ];
}

function mval(ms: Map<string, ResolvedMeasurement>, key: string): number | null {
  return ms.get(key)?.value ?? null;
}

export function levelForPct(pct: number | null): Level {
  if (pct === null) return "unknown";
  if (pct > 100) return "err";
  if (pct > 90) return "warn";
  return "ok";
}

/** Gewicht und Schwerpunkt (Y) aller Einbauten, gruppiert nach Baugruppe. Tagpolster = Nachtpolster, nur einmal gezählt. */
export function buildItems(project: Project): WeightItem[] {
  const index = indexNodes(project.nodes);
  const mats = new Map<string, Material>(project.materials.map((m) => [m.id, m]));
  const groups = new Map<string, { label: string; kg: number; my: number }>();
  const c = new Vector3();
  for (const n of project.nodes) {
    if (n.type !== "part" || n.modeOnly === "day") continue;
    const kg = partMass(n, mats);
    if (kg <= 0) continue;
    const m = worldMatrix(n.id, index);
    c.set(n.size.x / 2, n.size.y / 2, n.size.z / 2).applyMatrix4(m);
    const topId = topLevelAncestor(n.id, index);
    const top = index.get(topId);
    const g = groups.get(topId) ?? { label: top?.name ?? n.name, kg: 0, my: 0 };
    g.kg += kg;
    g.my += kg * c.y;
    groups.set(topId, g);
  }
  return [...groups.values()].map((g) => ({ label: g.label, kg: g.kg, y: g.kg > 0 ? g.my / g.kg : 0, source: "einbau" as const }));
}

export function partMass(n: PartNode, mats: Map<string, Material>): number {
  const product = findProduct(n.productId);
  if (product) return product.weightKg;
  const fastener = findFastener(n.fastenerId);
  if (fastener) return fastenerGrams(fastener) / 1000;
  const vol = ((n.size.x * n.size.y * n.size.z) / 1e9) * (n.category === "panel" ? areaFactor(n) : 1);
  return vol * (mats.get(n.materialId)?.density ?? 0);
}

/** Dämm- und Verkleidungsschichten aus der Fahrzeuggeometrie (volle Fläche, Alubutyl in Teilflächen → eher zu schwer). */
export function layerItems(project: Project, geom: VehicleGeometry | null): WeightItem[] {
  if (!geom) return [];
  const mats = new Map(project.materials.map((m) => [m.id, m]));
  const archLayer = project.layers.find((l) => l.enabled && l.zone === "wheelarch");
  const out = new Map<string, WeightItem>();
  for (const s of geom.solids) {
    if (s.kind !== "layer" || s.proxy) continue;
    const isArch = s.id.startsWith("layer-arch-");
    const layer = s.layerId && !isArch ? project.layers.find((l) => l.id === s.layerId) : archLayer;
    if (!layer) continue;
    let density = mats.get(s.layerPart === "batten" && layer.battens ? layer.battens.materialId : s.layerUpper && layer.upperMaterialId ? layer.upperMaterialId : layer.materialId)?.density ?? 0;
    // Radkastenverkleidung ist ein Paket (Alubutyl + Armaflex + Filz): Mischdichte ca. 200 kg/m³
    if (isArch) density = 200;
    // Quader der Radkastenverkleidung ist voll – nur die Hülle zählt (ca. 3 Flächen × Stärke)
    let vol = solidVolume(s) / 1e9;
    if (isArch) vol = ((s.size.y * s.size.z * 2 + s.size.x * s.size.y) * layer.thickness) / 1e9 / 2;
    const kg = vol * density;
    const y = s.matrix.elements[13]! + s.size.y / 2;
    const key = layer.id;
    const cur = out.get(key);
    if (cur) {
      cur.y = (cur.y * cur.kg + y * kg) / (cur.kg + kg || 1);
      cur.kg += kg;
    } else out.set(key, { label: layer.label, kg, y, source: "schicht" });
  }
  return [...out.values()];
}

export function computeWeight(project: Project, ms: Map<string, ResolvedMeasurement>, geom: VehicleGeometry | null): WeightResult {
  const ws: WeightSettings = project.planning?.weight ?? {};
  const gvw = mval(ms, "weight.gvw");
  const empty = mval(ms, "weight.empty");
  const wheelbase = mval(ms, "ext.wheelbase") ?? 2975;
  const rearAxleY = mval(ms, "arch.centerY") ?? 790;
  const frontAxleY = rearAxleY + wheelbase;
  const cargoLength = mval(ms, "cargo.floorLength") ?? 2167;
  const lengthM = (mval(ms, "ext.length") ?? 4753) / 1000;
  const seats = ws.seats ?? WEIGHT_DEFAULTS.seats;

  const build = buildItems(project);
  const layers = layerItems(project, geom);
  const loads = (ws.loads ?? defaultLoads(cargoLength)).filter((l) => l.enabled).map<WeightItem>((l) => ({ label: l.label, kg: l.kg, y: l.y, source: "beladung" }));
  const all = [...build, ...layers, ...loads];
  const buildKg = build.reduce((s, i) => s + i.kg, 0);
  const layersKg = layers.reduce((s, i) => s + i.kg, 0);
  const loadKg = loads.reduce((s, i) => s + i.kg, 0);

  const frontOf = (kg: number, y: number) => (kg * (y - rearAxleY)) / wheelbase;
  let addFront = 0;
  for (const i of all) addFront += frontOf(i.kg, i.y);
  const added = buildKg + layersKg + loadKg;
  const addRear = added - addFront;

  const emptyFrontEstimated = ws.emptyFrontKg == null;
  const emptyFront = empty != null ? ws.emptyFrontKg ?? empty * WEIGHT_DEFAULTS.emptyFrontShare : null;
  const emptyRear = empty != null && emptyFront != null ? empty - emptyFront : null;

  const fMax = ws.axleFrontMaxKg ?? mval(ms, "weight.axleFront") ?? WEIGHT_DEFAULTS.axleFrontMaxKg;
  const rMax = ws.axleRearMaxKg ?? mval(ms, "weight.axleRear") ?? WEIGHT_DEFAULTS.axleRearMaxKg;
  const fKg = emptyFront != null ? emptyFront + addFront : addFront;
  const rKg = emptyRear != null ? emptyRear + addRear : addRear;
  const fPct = emptyFront != null ? (fKg / fMax) * 100 : null;
  const rPct = emptyRear != null ? (rKg / rMax) * 100 : null;

  const totalKg = empty != null ? empty + added : null;
  const payloadKg = gvw != null && empty != null ? gvw - empty : null;
  const remainingKg = gvw != null && totalKg != null ? gvw - totalKg : null;
  let payloadLevel: Level = "unknown";
  if (remainingKg != null && payloadKg != null) payloadLevel = remainingKg < 0 ? "err" : remainingKg < Math.max(50, payloadKg * 0.1) ? "warn" : "ok";

  return {
    gvwKg: gvw,
    emptyKg: empty,
    buildKg,
    layersKg,
    loadKg,
    totalKg,
    remainingKg,
    payloadKg,
    payloadLevel,
    front: { kg: fKg, maxKg: fMax, pct: fPct, level: levelForPct(fPct) },
    rear: { kg: rKg, maxKg: rMax, pct: rPct, level: levelForPct(rPct) },
    frontSharePct: totalKg ? (fKg / totalKg) * 100 : null,
    wheelbase,
    rearAxleY,
    frontAxleY,
    emptyFrontEstimated,
    items: all.sort((a, b) => b.kg - a.kg),
    minPayloadKg: 10 * (seats + lengthM),
    seats,
  };
}

/* ---------- Lateral balance and saving ideas (weight manager) ---------- */

export interface LateralBalance {
  leftKg: number;
  rightKg: number;
  /** Centre of mass of the build across the vehicle (X, mm; negative = left, driver side). */
  centerX: number;
  level: Level;
}

/**
 * Left/right split of the build (furniture and products, without loads: their side is unknown).
 * A one-sided build makes the van lean and loads one wheel more; warn from 40 kg difference and 15 % of the build.
 */
export function lateralBalance(project: Project): LateralBalance {
  const index = indexNodes(project.nodes);
  const mats = new Map<string, Material>(project.materials.map((m) => [m.id, m]));
  const c = new Vector3();
  let left = 0;
  let right = 0;
  let mx = 0;
  for (const n of project.nodes) {
    if (n.type !== "part" || n.modeOnly === "day") continue;
    const kg = partMass(n, mats);
    if (kg <= 0) continue;
    c.set(n.size.x / 2, n.size.y / 2, n.size.z / 2).applyMatrix4(worldMatrix(n.id, index));
    mx += kg * c.x;
    if (c.x < 0) left += kg;
    else right += kg;
  }
  const total = left + right;
  const diff = Math.abs(left - right);
  const level: Level = total === 0 ? "unknown" : diff > 40 && diff > total * 0.15 ? "warn" : "ok";
  return { leftKg: left, rightKg: right, centerX: total > 0 ? mx / total : 0, level };
}

export interface SavingIdea {
  label: string;
  savingKg: number;
  /** Material id to switch to, if the idea is a material swap. */
  toMaterialId?: string;
  fromMaterialId?: string;
}

/** Lighter plywood for the same job (same thickness, same sheet format). */
const LIGHTER: Record<string, string> = { birch: "poplar", "birch-white": "poplar", mdf: "poplar", "mdf-white": "poplar", screenprint: "poplar", "plywood-hpl-white": "poplar", "plywood-hpl-anthracite": "poplar", "plywood-hpl-sage": "poplar" };

/**
 * Ways to save weight, largest first: swap heavy panel materials for poplar plywood (same thickness), and leave
 * the heaviest optional loads at home. Panels of the floor and the bed frame keep their material (load-bearing).
 */
export function savingIdeas(project: Project): SavingIdea[] {
  const mats = new Map<string, Material>(project.materials.map((m) => [m.id, m]));
  const bySwap = new Map<string, number>();
  for (const n of project.nodes) {
    if (n.type !== "part" || n.modeOnly === "day" || n.category !== "panel" || n.productId || n.fastenerId) continue;
    if (/boden|latte|lattenrost|rahmen|balken|träger/i.test(n.name)) continue;
    const to = LIGHTER[n.materialId];
    const from = mats.get(n.materialId);
    const alt = to ? mats.get(to) : undefined;
    if (!from || !alt || alt.density >= from.density) continue;
    const kg = partMass(n, mats) * (1 - alt.density / from.density);
    bySwap.set(`${from.id}|${alt.id}`, (bySwap.get(`${from.id}|${alt.id}`) ?? 0) + kg);
  }
  const ideas: SavingIdea[] = [];
  for (const [key, kg] of bySwap) {
    const [fromId, toId] = key.split("|") as [string, string];
    if (kg < 1) continue;
    ideas.push({ label: tr("Möbelplatten aus {0} durch {1} ersetzen (gleiche Stärke, nicht tragende Teile)", tr(mats.get(fromId)!.name), tr(mats.get(toId)!.name)), savingKg: kg, fromMaterialId: fromId, toMaterialId: toId });
  }
  const loads = (project.planning?.weight?.loads ?? []).filter((l) => l.enabled && l.kg >= 5 && !/beifahrer|hund|passenger|dog/i.test(l.label));
  for (const l of loads) ideas.push({ label: tr("Beladung „{0}“ prüfen: nur mitnehmen, was wirklich gebraucht wird", tr(l.label)), savingKg: l.kg * 0.3 });
  return ideas.sort((a, b) => b.savingKg - a.savingKg);
}

/** Swaps the material of the non-load-bearing panels (the action behind a saving idea). Returns the changed count. */
export function applyMaterialSwap(project: Project, fromId: string, toId: string): number {
  let n = 0;
  for (const p of project.nodes) {
    if (p.type !== "part" || p.category !== "panel" || p.materialId !== fromId || p.productId || p.fastenerId) continue;
    if (/boden|latte|lattenrost|rahmen|balken|träger/i.test(p.name)) continue;
    p.materialId = toId;
    n++;
  }
  return n;
}
