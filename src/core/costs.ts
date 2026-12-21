import type { VehicleGeometry } from "../vehicle/geometry";
import { computeBom } from "./bom";
import { computeCutPlan } from "./cutlist";
import type { MaterialCategory } from "./materials";
import type { CostCategory, CostEntry, Material, PartNode, Project } from "./model";
import { areaFactor } from "./panelCut";
import { findProduct, isElectricProduct, productLabel } from "./products";
import { tr } from "./i18n";

/**
 * Cost planner: an automatic estimate from the model (target) next to what was really spent (actual).
 *
 * The estimate buys whole sheets for sheet materials (from the optimised cut plan), prices other parts by their
 * largest face, products by their reference price, fasteners by the recommended packs and build layers by area.
 * Materials without an own price use reference prices per m² (ESTIMATED, German DIY stores 2026). Everything the
 * model cannot price (electrics, vehicle work, tools) is entered as manual target items.
 */

export const COST_CATEGORIES: readonly CostCategory[] = ["panels", "materials", "products", "hardware", "layers", "electrics", "other"];

export const COST_CATEGORY_LABEL: Record<CostCategory, string> = {
  panels: tr("Plattenmaterial"),
  materials: tr("Holz, Polster, sonstiges Material"),
  products: tr("Geräte und Kaufteile"),
  hardware: tr("Schrauben und Beschläge"),
  layers: tr("Dämmung und Verkleidung"),
  electrics: tr("Elektrik"),
  other: tr("Sonstiges"),
};

/** Default budget when the project has none (same as the build generator). */
export const DEFAULT_BUDGET_EUR = 4500;

/** Reference price: € per m² and mm thickness (`perMm`) or € per m² regardless of thickness (`flat`). */
type RefPrice = { perMm: number } | { flat: number };

const PRICE_BY_ID: Record<string, RefPrice> = {
  birch: { perMm: 3.0 },
  "birch-white": { perMm: 3.4 },
  poplar: { perMm: 2.0 },
  "poplar-light": { perMm: 2.2 },
  mdf: { perMm: 0.8 },
  "plywood-hpl-white": { perMm: 4.2 },
  "plywood-hpl-anthracite": { perMm: 4.2 },
  "plywood-hpl-sage": { perMm: 4.2 },
  screenprint: { perMm: 3.2 },
  "cork-board": { perMm: 2.5 },
  alubutyl: { flat: 25 },
  armaflex: { perMm: 2.4 },
  "armaflex-sk": { perMm: 2.6 },
  felt: { flat: 8 },
  foam: { perMm: 0.4 },
  vinyl: { flat: 22 },
};

const PRICE_BY_CATEGORY: Partial<Record<MaterialCategory, RefPrice>> = {
  "Holz hell": { perMm: 4.0 },
  "Holz dunkel": { perMm: 5.0 },
  Plattenwerkstoffe: { perMm: 1.5 },
  "Wand- & Deckenverkleidung": { flat: 28 },
  "Akustik (Decke & Wand)": { flat: 70 },
  "Filz & Teppich (Wand)": { flat: 15 },
  Bodenbelag: { flat: 25 },
  "Polster & Stoffe": { flat: 120 },
  "Leder & Kunstleder": { flat: 45 },
  "Arbeitsplatte & Stein": { flat: 120 },
  "Fliesen & Spritzschutz": { flat: 60 },
  Dämmung: { flat: 12 },
};

/** € per m² of a material at the given thickness; `estimated` = reference price, not the user's own. */
export function materialPricePerM2(mat: Material | undefined, thicknessMm: number): { eur: number; estimated: boolean } | null {
  if (!mat) return null;
  if (mat.pricePerM2 != null) return { eur: mat.pricePerM2, estimated: false };
  const ref = PRICE_BY_ID[mat.id] ?? (mat.category ? PRICE_BY_CATEGORY[mat.category as MaterialCategory] : undefined);
  if (!ref) return null;
  return { eur: "flat" in ref ? ref.flat : ref.perMm * Math.max(3, thicknessMm), estimated: true };
}

/** Reference prices for bought hardware without a product entry, by part name (per piece, ESTIMATED). */
const HARDWARE_PRICES: [RegExp, string, number][] = [
  [/schwerlast/i, "Schwerlastauszug", 45],
  [/vollauszug|auszugsschiene|schiene/i, "Vollauszug / Schiene", 14],
  [/gasdruckfeder|gasfeder/i, "Gasdruckfeder", 12],
  [/klavierband|scharnier|topfband/i, "Scharnier / Klavierband", 6],
  [/push-lock|verschluss|schloss/i, "Push-Lock / Verschluss", 5],
  [/griff|knopf/i, "Griff / Knopf", 4],
  [/klappbein|möbelfuß/i, "Klappbein / Möbelfuß", 9],
];

/** Hardware group and price per piece for a part name, or null when unknown. */
export function hardwarePrice(name: string): { label: string; eur: number } | null {
  for (const [re, label, eur] of HARDWARE_PRICES) if (re.test(name)) return { label: tr(label), eur };
  return null;
}

export interface CostLine {
  label: string;
  category: CostCategory;
  eur: number;
  /** Uses reference prices (true) or the user's own material prices (false). */
  estimated: boolean;
  detail: string;
}

export interface CategorySummary {
  category: CostCategory;
  /** Automatic estimate plus manual target items. */
  plannedEur: number;
  actualEur: number;
}

export type CostLevel = "ok" | "warn" | "err";

export interface CostPlan {
  /** Automatic estimate from the model. */
  lines: CostLine[];
  /** Manual target items (things the model does not contain). */
  planned: CostEntry[];
  expenses: CostEntry[];
  byCategory: CategorySummary[];
  estimateEur: number;
  plannedEur: number;
  actualEur: number;
  budgetEur: number;
  /** Per category the larger of target and actual: what the build will probably cost in the end. */
  forecastEur: number;
  remainingEur: number;
  level: CostLevel;
  /** Parts and products the estimate could not price. */
  unpriced: string[];
}

const round = (v: number) => Math.round(v * 100) / 100;

/** Largest face of a part in m² (bounding rectangle, free cuts reduce panels by their area factor). */
function faceArea(n: PartNode): { m2: number; thickness: number } {
  const s = [n.size.x, n.size.y, n.size.z].sort((a, b) => b - a) as [number, number, number];
  return { m2: ((s[0] * s[1]) / 1e6) * (n.category === "panel" ? areaFactor(n) : 1), thickness: s[2] };
}

/** Automatic estimate from the model (without manual items). */
export function estimateCosts(project: Project, geom: VehicleGeometry | null = null): { lines: CostLine[]; unpriced: string[] } {
  const mats = new Map(project.materials.map((m) => [m.id, m]));
  const lines: CostLine[] = [];
  const unpriced = new Set<string>();

  // Sheet materials: whole sheets from the optimised cut plan
  const plan = computeCutPlan(project);
  for (const g of plan.groups) {
    const price = materialPricePerM2(mats.get(g.materialId), g.thickness);
    if (!price) {
      unpriced.add(tr("{0} {1} mm", g.materialName, g.thickness));
      continue;
    }
    lines.push({
      label: tr("{0} {1} mm", g.materialName, g.thickness),
      category: "panels",
      eur: round(g.areaM2 * price.eur),
      estimated: price.estimated,
      detail: tr("{0} Platte(n) {1} × {2} mm", g.sheets.length, g.sheetLength, g.sheetWidth),
    });
  }

  // Everything else that is cut or bought by area, grouped by material and thickness
  const other = new Map<string, { label: string; m2: number; eur: number; estimated: boolean }>();
  const hardware = new Map<string, { n: number; each: number }>();
  const products = new Map<string, { label: string; n: number; each: number | undefined; electrics: boolean }>();
  for (const n of project.nodes) {
    if (n.type !== "part" || n.modeOnly === "day" || n.fastenerId) continue;
    const product = findProduct(n.productId);
    if (product) {
      const cur = products.get(product.id) ?? { label: productLabel(product), n: 0, each: product.priceEur, electrics: isElectricProduct(product) };
      cur.n += 1;
      products.set(product.id, cur);
      continue;
    }
    if (n.category === "hardware") {
      const price = hardwarePrice(n.name);
      if (!price) {
        unpriced.add(tr(n.name).replace(/\s+–\s.*$/, "").replace(/\s*S?\d+$/, "").replace(/\s+(links|rechts|vorne|hinten|oben|unten|left|right|front|rear)$/i, ""));
        continue;
      }
      const cur = hardware.get(price.label) ?? { n: 0, each: price.eur };
      cur.n += 1;
      hardware.set(price.label, cur);
      continue;
    }
    const mat = mats.get(n.materialId);
    if (n.category === "panel" && mat?.sheetFormat) continue; // already in the sheets
    const { m2, thickness } = faceArea(n);
    const price = materialPricePerM2(mat, thickness);
    const label = tr("{0} {1} mm", mat ? tr(mat.name) : n.materialId, Math.round(thickness));
    if (!price) {
      unpriced.add(label);
      continue;
    }
    const cur = other.get(label) ?? { label, m2: 0, eur: 0, estimated: price.estimated };
    cur.m2 += m2;
    cur.eur += m2 * price.eur;
    other.set(label, cur);
  }
  for (const o of other.values()) lines.push({ label: o.label, category: "materials", eur: round(o.eur), estimated: o.estimated, detail: tr("{0} m²", o.m2.toFixed(2)) });
  for (const p of products.values()) {
    if (p.each == null) {
      unpriced.add(p.label);
      continue;
    }
    lines.push({ label: p.label, category: p.electrics ? "electrics" : "products", eur: round(p.each * p.n), estimated: true, detail: tr("{0} Stück", p.n) });
  }
  for (const [name, h] of hardware) lines.push({ label: name, category: "hardware", eur: round(h.each * h.n), estimated: true, detail: tr("{0} Stück", h.n) });
  for (const f of computeBom(project).fasteners) lines.push({ label: f.spec.label, category: "hardware", eur: f.costEur, estimated: true, detail: tr("{0} × {1} Stück", f.packs, f.spec.pack) });

  // Build layers (insulation, wall and floor coverings) by area
  if (geom) {
    const area = new Map<string, number>();
    for (const s of geom.solids) {
      if (s.kind !== "layer" || s.proxy || !s.layerId || s.layerPart === "batten") continue;
      const layer = project.layers.find((l) => l.id === s.layerId);
      if (!layer || !layer.enabled || layer.thickness <= 0) continue;
      const m2 = (s.size.x * s.size.y * s.size.z) / layer.thickness / 1e6;
      area.set(layer.id, (area.get(layer.id) ?? 0) + m2);
    }
    for (const [id, m2] of area) {
      const layer = project.layers.find((l) => l.id === id)!;
      const price = materialPricePerM2(mats.get(layer.materialId), layer.thickness);
      if (!price) {
        unpriced.add(tr(layer.label));
        continue;
      }
      lines.push({ label: tr(layer.label), category: "layers", eur: round(m2 * price.eur), estimated: price.estimated, detail: tr("{0} m²", m2.toFixed(1)) });
    }
  }
  return { lines: lines.filter((l) => l.eur > 0).sort((a, b) => b.eur - a.eur), unpriced: [...unpriced].sort() };
}

/** Target vs actual per category, budget, forecast. */
export function computeCostPlan(project: Project, geom: VehicleGeometry | null = null): CostPlan {
  const cs = project.planning?.costs ?? {};
  const { lines, unpriced } = estimateCosts(project, geom);
  const planned = cs.planned ?? [];
  const expenses = cs.expenses ?? [];
  const byCategory = COST_CATEGORIES.map<CategorySummary>((category) => ({
    category,
    plannedEur: round(lines.filter((l) => l.category === category).reduce((s, l) => s + l.eur, 0) + planned.filter((e) => e.category === category).reduce((s, e) => s + e.eur, 0)),
    actualEur: round(expenses.filter((e) => e.category === category).reduce((s, e) => s + e.eur, 0)),
  }));
  const estimateEur = round(lines.reduce((s, l) => s + l.eur, 0));
  const plannedEur = round(byCategory.reduce((s, c) => s + c.plannedEur, 0));
  const actualEur = round(byCategory.reduce((s, c) => s + c.actualEur, 0));
  const forecastEur = round(byCategory.reduce((s, c) => s + Math.max(c.plannedEur, c.actualEur), 0));
  const budgetEur = cs.budgetEur ?? DEFAULT_BUDGET_EUR;
  const remainingEur = round(budgetEur - forecastEur);
  const level: CostLevel = remainingEur < 0 ? "err" : remainingEur < budgetEur * 0.1 ? "warn" : "ok";
  return { lines, planned, expenses, byCategory, estimateEur, plannedEur, actualEur, budgetEur, forecastEur, remainingEur, level, unpriced };
}

const num = (v: number) => v.toLocaleString("de-DE", { minimumFractionDigits: 2, maximumFractionDigits: 2, useGrouping: false });
const cell = (s: string) => (/[;"\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s);

/** Cost plan as CSV (Excel, German format). */
export function costPlanToCsv(plan: CostPlan, projectName: string): string {
  const out = [[tr("Art"), tr("Kategorie"), tr("Posten"), tr("Betrag [€]"), tr("Datum"), tr("Hinweis")].join(";")];
  for (const l of plan.lines) out.push([tr("Soll (geschätzt)"), COST_CATEGORY_LABEL[l.category], l.label, num(l.eur), "", l.detail].map(cell).join(";"));
  for (const e of plan.planned) out.push([tr("Soll (manuell)"), COST_CATEGORY_LABEL[e.category], e.label, num(e.eur), e.date ?? "", e.note ?? ""].map(cell).join(";"));
  for (const e of plan.expenses) out.push([tr("Ist"), COST_CATEGORY_LABEL[e.category], e.label, num(e.eur), e.date ?? "", e.note ?? ""].map(cell).join(";"));
  out.push("");
  out.push([tr("Projekt"), cell(projectName)].join(";"));
  out.push([tr("Budget"), num(plan.budgetEur)].join(";"));
  out.push([tr("Soll gesamt"), num(plan.plannedEur)].join(";"));
  out.push([tr("Ist gesamt"), num(plan.actualEur)].join(";"));
  out.push([tr("Prognose"), num(plan.forecastEur)].join(";"));
  return "\uFEFF" + out.join("\r\n") + "\r\n";
}
