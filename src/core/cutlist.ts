import type { Axis, CutSettings, Material, PanelCut, PartNode, Project } from "./model";
import { describeCut, planeSize, rotateCut90, type TemplatePiece } from "./panelCut";
import { indexNodes, topLevelAncestor } from "./transforms";
import { tr } from "./i18n";

/**
 * Zuschnittliste mit Plattenoptimierung (MaxRects, „Best Short Side Fit“).
 * Jede Platte wird um die Besäumung verkleinert, jedes Teil um die Schnittfuge vergrößert.
 * Maserung: Bei „Maserung beachten“ liegt die Maserrichtung des Teils (grain) parallel zur Plattenlänge.
 */

export interface CutPiece {
  partNo: string;
  name: string;
  assembly: string;
  /** Länge entlang der Maserung bzw. größere Seite */
  length: number;
  width: number;
  thickness: number;
  /** Drehen erlaubt (keine Maserung zu beachten) */
  canRotate: boolean;
  edges: string;
  /** Freier Zuschnitt im Teilesystem: u entlang length, v entlang width (fehlt = Rechteck) */
  cut?: PanelCut;
  /** „Rechteck“ oder Konturbeschreibung */
  shape: string;
}

export interface Placement {
  piece: CutPiece;
  /** Lage auf der Platte (mm, ab Plattenecke inkl. Besäumung) */
  x: number;
  y: number;
  /** Ausdehnung entlang Plattenlänge (x) und -breite (y) */
  w: number;
  h: number;
  rotated: boolean;
}

export interface Sheet {
  index: number;
  length: number;
  width: number;
  placements: Placement[];
  usedM2: number;
  /** Ausnutzung in % */
  yieldPct: number;
  /** Reusable rest pieces (mm, from the sheet corner), largest first */
  offcuts: { x: number; y: number; w: number; h: number }[];
}

export interface CutGroup {
  materialId: string;
  materialName: string;
  thickness: number;
  sheetLength: number;
  sheetWidth: number;
  sheets: Sheet[];
  pieces: CutPiece[];
  tooLarge: CutPiece[];
  areaM2: number;
  wasteM2: number;
  costEur: number | null;
}

export interface CutPlan {
  groups: CutGroup[];
  /** Platten ohne Plattenformat im Material (z. B. Massivholz-Lamellen) – nur als Liste */
  unplanned: CutPiece[];
  kerf: number;
  trim: number;
  respectGrain: boolean;
}

export const CUT_DEFAULTS = { kerf: 4, trim: 10, respectGrain: true };

export function resolveCut(s: CutSettings | undefined) {
  return { kerf: s?.kerf ?? CUT_DEFAULTS.kerf, trim: s?.trim ?? CUT_DEFAULTS.trim, respectGrain: s?.respectGrain ?? CUT_DEFAULTS.respectGrain };
}

function edgesText(p: PartNode): string {
  const e = p.edges;
  const list = [e.front && "vorne", e.back && "hinten", e.left && "links", e.right && "rechts"].filter(Boolean);
  return list.length ? list.join(", ") : "–";
}

/** Plattenmaße eines Teils; length = Maserrichtung (grain "length" = größere Seite, "width" = kleinere Seite). */
export function pieceOf(p: PartNode, assembly: string, respectGrain: boolean): CutPiece {
  const axes: Axis[] = ["x", "y", "z"];
  const others = axes.filter((a) => a !== p.thicknessAxis).map((a) => p.size[a]);
  const big = Math.max(others[0]!, others[1]!);
  const small = Math.min(others[0]!, others[1]!);
  const r = (v: number) => Math.round(v * 10) / 10;
  const alongGrain = p.grain === "width" ? small : big;
  const across = p.grain === "width" ? big : small;
  return {
    partNo: p.partNo,
    name: tr(p.name),
    assembly,
    length: r(alongGrain),
    width: r(across),
    thickness: r(p.size[p.thicknessAxis]),
    canRotate: !respectGrain || p.grain === "none",
    edges: edgesText(p),
    shape: describeCut(p.cut),
    ...(p.cut ? { cut: pieceCut(p, alongGrain) } : {}),
  };
}

/** Kontur so drehen, dass u entlang der Länge (Maserrichtung) des Zuschnitts läuft */
function pieceCut(p: PartNode, alongGrain: number): PanelCut {
  const { w } = planeSize(p);
  const uIsLength = Math.abs(w - alongGrain) < 1e-6;
  return uIsLength ? p.cut! : rotateCut90(p.cut!, w);
}

interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Placement rule: best short side fit, best area fit, bottom-left (lowest y, then x). */
export type FitRule = "bssf" | "baf" | "bl";
/** Order the pieces are placed in. */
export type SortRule = "longSide" | "area" | "perimeter" | "width";

class MaxRects {
  free: Rect[];
  constructor(readonly W: number, readonly H: number, readonly rule: FitRule = "bssf") {
    this.free = [{ x: 0, y: 0, w: W, h: H }];
  }

  private score(f: Rect, w: number, h: number): number {
    if (this.rule === "baf") return (f.w * f.h - w * h) * 1e3 + Math.min(f.w - w, f.h - h);
    if (this.rule === "bl") return f.y * 1e6 + f.x;
    return Math.min(f.w - w, f.h - h) * 1e6 + Math.max(f.w - w, f.h - h);
  }

  /** Best free spot for the rule, or null */
  find(w: number, h: number, canRotate: boolean): { rect: Rect; score: number; rotated: boolean } | null {
    let best: { rect: Rect; score: number; rotated: boolean } | null = null;
    for (const f of this.free) {
      for (const [ww, hh, rot] of canRotate ? ([[w, h, false], [h, w, true]] as const) : ([[w, h, false]] as const)) {
        if (ww <= f.w + 1e-6 && hh <= f.h + 1e-6) {
          const score = this.score(f, ww, hh);
          if (!best || score < best.score) best = { rect: { x: f.x, y: f.y, w: ww, h: hh }, score, rotated: rot };
        }
      }
    }
    return best;
  }

  place(r: Rect) {
    const next: Rect[] = [];
    for (const f of this.free) {
      if (r.x >= f.x + f.w || r.x + r.w <= f.x || r.y >= f.y + f.h || r.y + r.h <= f.y) {
        next.push(f);
        continue;
      }
      if (r.x > f.x) next.push({ x: f.x, y: f.y, w: r.x - f.x, h: f.h });
      if (r.x + r.w < f.x + f.w) next.push({ x: r.x + r.w, y: f.y, w: f.x + f.w - r.x - r.w, h: f.h });
      if (r.y > f.y) next.push({ x: f.x, y: f.y, w: f.w, h: r.y - f.y });
      if (r.y + r.h < f.y + f.h) next.push({ x: f.x, y: r.y + r.h, w: f.w, h: f.y + f.h - r.y - r.h });
    }
    // Drop free rectangles contained in another one
    this.free = next.filter((a, i) => !next.some((b, j) => j !== i && a.x >= b.x && a.y >= b.y && a.x + a.w <= b.x + b.w && a.y + a.h <= b.y + b.h && (j < i || a.w !== b.w || a.h !== b.h || a.x !== b.x || a.y !== b.y)));
  }
}

const SORTS: Record<SortRule, (a: CutPiece, b: CutPiece) => number> = {
  longSide: (a, b) => Math.max(b.length, b.width) - Math.max(a.length, a.width) || b.length * b.width - a.length * a.width,
  area: (a, b) => b.length * b.width - a.length * a.width || Math.max(b.length, b.width) - Math.max(a.length, a.width),
  perimeter: (a, b) => b.length + b.width - (a.length + a.width),
  width: (a, b) => Math.min(b.length, b.width) - Math.min(a.length, a.width) || Math.max(b.length, b.width) - Math.max(a.length, a.width),
};

/** Smallest offcut worth keeping (mm). */
export const OFFCUT_MIN = { short: 100, area: 60_000 };

/** Large, non-overlapping rest pieces of a sheet (greedy over the free rectangles, largest first). */
function offcutsOf(free: Rect[], trim: number, kerf: number): Rect[] {
  const out: Rect[] = [];
  const cands = free.map((f) => ({ x: f.x, y: f.y, w: f.w - kerf, h: f.h - kerf })).filter((f) => Math.min(f.w, f.h) >= OFFCUT_MIN.short && f.w * f.h >= OFFCUT_MIN.area);
  cands.sort((a, b) => b.w * b.h - a.w * a.h);
  for (const c of cands) if (!out.some((o) => c.x < o.x + o.w && c.x + c.w > o.x && c.y < o.y + o.h && c.y + c.h > o.y)) out.push(c);
  return out.map((o) => ({ ...o, x: o.x + trim, y: o.y + trim }));
}

function packWith(pieces: CutPiece[], sheetL: number, sheetW: number, kerf: number, trim: number, sort: SortRule, rule: FitRule): { sheets: Sheet[]; tooLarge: CutPiece[] } {
  const W = sheetL - 2 * trim + kerf;
  const H = sheetW - 2 * trim + kerf;
  const sorted = [...pieces].sort(SORTS[sort]);
  const bins: { mr: MaxRects; sheet: Sheet }[] = [];
  const tooLarge: CutPiece[] = [];
  for (const p of sorted) {
    const w = p.length + kerf;
    const h = p.width + kerf;
    const fits = (w <= W && h <= H) || (p.canRotate && h <= W && w <= H);
    if (!fits) {
      tooLarge.push(p);
      continue;
    }
    let best: { bin: (typeof bins)[number]; r: NonNullable<ReturnType<MaxRects["find"]>> } | null = null;
    // First sheet with room (keeps later sheets empty for big pieces), best spot on it
    for (const bin of bins) {
      const r = bin.mr.find(w, h, p.canRotate);
      if (r) {
        best = { bin, r };
        break;
      }
    }
    if (!best) {
      const mr = new MaxRects(W, H, rule);
      const bin = { mr, sheet: { index: bins.length + 1, length: sheetL, width: sheetW, placements: [], usedM2: 0, yieldPct: 0, offcuts: [] } as Sheet };
      bins.push(bin);
      best = { bin, r: mr.find(w, h, p.canRotate)! };
    }
    best.bin.mr.place(best.r.rect);
    best.bin.sheet.placements.push({ piece: p, x: trim + best.r.rect.x, y: trim + best.r.rect.y, w: best.r.rect.w - kerf, h: best.r.rect.h - kerf, rotated: best.r.rotated });
  }
  const sheets = bins.map((b) => {
    const used = b.sheet.placements.reduce((s, pl) => s + pl.w * pl.h, 0) / 1e6;
    return { ...b.sheet, usedM2: used, yieldPct: (used / ((sheetL * sheetW) / 1e6)) * 100, offcuts: offcutsOf(b.mr.free, trim, kerf) };
  });
  return { sheets, tooLarge };
}

/** Quality of a packing: fewer sheets first, then the largest single offcut (a big rest piece is reusable). */
function packScore(sheets: Sheet[]): number {
  const largest = Math.max(0, ...sheets.flatMap((s) => s.offcuts.map((o) => o.w * o.h)));
  return sheets.length * 1e9 - largest / 1e3;
}

/**
 * Packs the pieces onto sheets. Tries every combination of piece order and placement rule and keeps the best
 * result (fewest sheets, then the largest reusable offcut). Exported for tests.
 */
export function packPieces(pieces: CutPiece[], sheetL: number, sheetW: number, kerf: number, trim: number): { sheets: Sheet[]; tooLarge: CutPiece[]; strategy: string } {
  let best: ({ sheets: Sheet[]; tooLarge: CutPiece[] } & { strategy: string; score: number }) | null = null;
  for (const sort of Object.keys(SORTS) as SortRule[])
    for (const rule of ["bssf", "baf", "bl"] as FitRule[]) {
      const r = packWith(pieces, sheetL, sheetW, kerf, trim, sort, rule);
      const score = packScore(r.sheets);
      if (!best || score < best.score - 1e-6) best = { ...r, strategy: `${sort}/${rule}`, score };
    }
  return { sheets: best!.sheets, tooLarge: best!.tooLarge, strategy: best!.strategy };
}

export function computeCutPlan(project: Project): CutPlan {
  const { kerf, trim, respectGrain } = resolveCut(project.planning?.cut);
  const index = indexNodes(project.nodes);
  const mats = new Map<string, Material>(project.materials.map((m) => [m.id, m]));
  const byGroup = new Map<string, CutPiece[]>();
  const unplanned: CutPiece[] = [];
  for (const n of project.nodes) {
    if (n.type !== "part" || n.category !== "panel" || n.modeOnly === "day" || n.productId) continue;
    const top = index.get(topLevelAncestor(n.id, index));
    const piece = pieceOf(n, top && top.id !== n.id ? tr(top.name) : "–", respectGrain);
    const mat = mats.get(n.materialId);
    if (!mat?.sheetFormat) {
      unplanned.push(piece);
      continue;
    }
    const key = `${n.materialId}|${piece.thickness}`;
    const list = byGroup.get(key) ?? [];
    list.push(piece);
    byGroup.set(key, list);
  }
  const groups: CutGroup[] = [];
  for (const [key, pieces] of byGroup) {
    const [materialId, th] = key.split("|") as [string, string];
    const mat = mats.get(materialId)!;
    const sf = mat.sheetFormat!;
    const { sheets, tooLarge } = packPieces(pieces, sf.length, sf.width, kerf, trim);
    const areaM2 = sheets.length * (sf.length * sf.width) / 1e6;
    const used = sheets.reduce((s, sh) => s + sh.usedM2, 0);
    groups.push({
      materialId,
      materialName: tr(mat.name),
      thickness: Number(th),
      sheetLength: sf.length,
      sheetWidth: sf.width,
      sheets,
      pieces: [...pieces].sort((a, b) => a.assembly.localeCompare(b.assembly, "de") || a.partNo.localeCompare(b.partNo)),
      tooLarge,
      areaM2,
      wasteM2: areaM2 - used,
      costEur: mat.pricePerM2 != null ? areaM2 * mat.pricePerM2 : null,
    });
  }
  groups.sort((a, b) => a.materialName.localeCompare(b.materialName, "de") || a.thickness - b.thickness);
  return { groups, unplanned, kerf, trim, respectGrain };
}

const num = (v: number, d = 1) => v.toLocaleString("de-DE", { maximumFractionDigits: d, useGrouping: false });
const cell = (s: string) => (/[;"\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s);

/** Zuschnittliste als CSV (Excel, deutsches Format) – geeignet für Baumarkt- bzw. Online-Zuschnitt. */
export function cutPlanToCsv(plan: CutPlan, projectName: string): string {
  const lines = [[tr("Material"), tr("Stärke [mm]"), tr("Platte Nr."), tr("Bauteilnummer"), tr("Bezeichnung"), tr("Länge [mm] (Maserung)"), tr("Breite [mm]"), tr("Gedreht"), tr("Kanten"), tr("Zuschnitt"), tr("Baugruppe"), tr("Lage X [mm]"), tr("Lage Y [mm]")].join(";")];
  for (const g of plan.groups) {
    for (const s of g.sheets) {
      for (const pl of s.placements) {
        lines.push([g.materialName, num(g.thickness), String(s.index), pl.piece.partNo, tr(pl.piece.name), num(pl.piece.length), num(pl.piece.width), pl.rotated ? tr("ja") : tr("nein"), pl.piece.edges, pl.piece.shape, pl.piece.assembly, num(pl.x), num(pl.y)].map(cell).join(";"));
      }
    }
    for (const p of g.tooLarge) lines.push([g.materialName, num(g.thickness), tr("ZU GROSS"), p.partNo, tr(p.name), num(p.length), num(p.width), "", p.edges, p.shape, p.assembly, "", ""].map(cell).join(";"));
  }
  for (const p of plan.unplanned) lines.push([tr("ohne Plattenformat"), num(p.thickness), "–", p.partNo, tr(p.name), num(p.length), num(p.width), "", p.edges, p.shape, p.assembly, "", ""].map(cell).join(";"));
  lines.push("");
  lines.push(tr("Projekt;{0}", cell(projectName)));
  lines.push(tr("Schnittfuge [mm];{0};Besäumung [mm];{1};Maserung beachtet;{2}", num(plan.kerf), num(plan.trim), plan.respectGrain ? tr("ja") : tr("nein")));
  return "﻿" + lines.join("\r\n") + "\r\n";
}

/** Alle frei zugeschnittenen Teile als Schablonen (Länge = u, Breite = v) */
export function cutTemplates(plan: CutPlan): TemplatePiece[] {
  const out: TemplatePiece[] = [];
  for (const g of plan.groups) for (const p of g.pieces) if (p.cut) out.push({ partNo: p.partNo, name: p.name, materialName: g.materialName, thickness: p.thickness, w: p.length, h: p.width, cut: p.cut });
  for (const p of plan.unplanned) if (p.cut) out.push({ partNo: p.partNo, name: p.name, materialName: tr("ohne Plattenformat"), thickness: p.thickness, w: p.length, h: p.width, cut: p.cut });
  return out;
}
