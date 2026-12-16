import { findProduct } from "./products";
import { FASTENERS, fastenerGrams, findFastener, packsFor, FINISH_LABEL, type FastenerSpec } from "./fasteners";
import type { Axis, Material, PartNode, Project } from "./model";
import { indexNodes, topLevelAncestor } from "./transforms";
import { areaFactor, describeCut } from "./panelCut";
import { tr } from "./i18n";

export interface BomRow {
  partNos: string[];
  name: string;
  /** größere Plattenabmessung */
  length: number;
  width: number;
  thickness: number;
  materialId: string;
  materialName: string;
  count: number;
  edges: string;
  /** Zuschnitt: „Rechteck“ oder Konturbeschreibung (freier Zuschnitt) */
  shape: string;
  assembly: string;
  /** m² je Stück (Hüllrechteck = benötigte Plattenfläche) */
  area: number;
  /** kg gesamt, GESCHÄTZT aus Richtdichte */
  weightKgEstimated: number;
  category: PartNode["category"];
}

/** Gesetzte Befestiger, je Typ zusammengefasst */
export interface FastenerBomRow {
  spec: FastenerSpec;
  count: number;
  partNos: string[];
  /** Baugruppen bzw. „Karosserie“, in denen der Typ sitzt */
  where: string[];
  gramsTotal: number;
  /** Kaufempfehlung: Bedarf + Reserve auf volle Packungen */
  packs: number;
  pieces: number;
  /** Richtpreis für die empfohlenen Packungen (GESCHÄTZT) */
  costEur: number;
}

export interface BomSummary {
  rows: BomRow[];
  fasteners: FastenerBomRow[];
  totalWeightKgEstimated: number;
  materialAreas: { materialName: string; thickness: number; areaM2: number; sheets: number | null; cost: number | null }[];
}

function panelDims(p: PartNode): { length: number; width: number; thickness: number } {
  const axes: Axis[] = ["x", "y", "z"];
  const t = p.size[p.thicknessAxis];
  const others = axes.filter((a) => a !== p.thicknessAxis).map((a) => p.size[a]);
  const [a, b] = others as [number, number];
  return { length: Math.max(a, b), width: Math.min(a, b), thickness: t };
}

function edgesText(p: PartNode): string {
  const e = p.edges;
  const list = [e.front && tr("vorne"), e.back && tr("hinten"), e.left && tr("links"), e.right && tr("rechts")].filter(Boolean);
  return list.length ? list.join(", ") : "–";
}

const r1 = (v: number) => Math.round(v * 10) / 10;

export function computeBom(project: Project): BomSummary {
  const index = indexNodes(project.nodes);
  const mats = new Map<string, Material>(project.materials.map((m) => [m.id, m]));
  const groups = new Map<string, BomRow>();
  const fastenerMap = new Map<string, FastenerBomRow>();
  let total = 0;
  for (const n of project.nodes) {
    if (n.type !== "part") continue;
    const fs = findFastener(n.fastenerId);
    if (fs) {
      if (n.modeOnly === "day") continue;
      const top = index.get(topLevelAncestor(n.id, index));
      const where = top && top.id !== n.id ? top.name : tr("Karosserie");
      const g = fastenerGrams(fs);
      total += g / 1000;
      const cur = fastenerMap.get(fs.id) ?? { spec: fs, count: 0, partNos: [], where: [], gramsTotal: 0, packs: 0, pieces: 0, costEur: 0 };
      cur.count += 1;
      cur.partNos.push(n.partNo);
      cur.gramsTotal += g;
      if (!cur.where.includes(where)) cur.where.push(where);
      fastenerMap.set(fs.id, cur);
      continue;
    }
    // Tag-Anordnung der Polster = dieselben Polster wie die Matratze (nachts): nur einmal zählen
    if (n.modeOnly === "day") continue;
    const d = panelDims(n);
    const mat = mats.get(n.materialId);
    const top = index.get(topLevelAncestor(n.id, index));
    const assembly = top && top.id !== n.id ? tr(top.name) : "–";
    const shape = n.category === "panel" ? describeCut(n.cut) : "–";
    const vol = ((n.size.x * n.size.y * n.size.z) / 1e9) * (n.category === "panel" ? areaFactor(n) : 1); // m³
    const product = findProduct(n.productId);
    const kg = product ? product.weightKg : vol * (mat?.density ?? 0);
    total += kg;
    const key = [n.category, n.productId ?? "", n.name.replace(/\s*S\d+$/, ""), r1(d.length), r1(d.width), r1(d.thickness), n.materialId, edgesText(n), shape, assembly, n.cut ? JSON.stringify(n.cut) : ""].join("|");
    const row = groups.get(key);
    if (row) {
      row.count += 1;
      row.partNos.push(n.partNo);
      row.weightKgEstimated += kg;
    } else {
      groups.set(key, {
        partNos: [n.partNo],
        name: tr(n.name),
        length: r1(d.length),
        width: r1(d.width),
        thickness: r1(d.thickness),
        materialId: n.materialId,
        materialName: product ? tr("Kaufteil {0} {1}", tr(product.manufacturer), tr(product.model)) : (mat ? tr(mat.name) : n.materialId),
        count: 1,
        edges: edgesText(n),
        shape,
        assembly,
        area: (d.length * d.width) / 1e6,
        weightKgEstimated: kg,
        category: n.category,
      });
    }
  }
  const rows = [...groups.values()].sort((a, b) => a.assembly.localeCompare(b.assembly, "de") || a.partNos[0]!.localeCompare(b.partNos[0]!));
  const areaMap = new Map<string, { materialName: string; thickness: number; areaM2: number; mat?: Material }>();
  for (const r of rows) {
    if (r.category !== "panel") continue;
    const k = `${r.materialId}|${r.thickness}`;
    const cur = areaMap.get(k) ?? { materialName: r.materialName, thickness: r.thickness, areaM2: 0, ...(mats.get(r.materialId) ? { mat: mats.get(r.materialId)! } : {}) };
    cur.areaM2 += r.area * r.count;
    areaMap.set(k, cur);
  }
  const materialAreas = [...areaMap.values()].map((a) => {
    const sf = a.mat?.sheetFormat;
    // Plattenanzahl nur als Untergrenze (reine Flächenrechnung ohne Verschnittoptimierung)
    const sheets = sf ? Math.ceil(a.areaM2 / ((sf.length * sf.width) / 1e6)) : null;
    const cost = a.mat?.pricePerM2 != null ? a.areaM2 * a.mat.pricePerM2 : null;
    return { materialName: a.materialName, thickness: a.thickness, areaM2: a.areaM2, sheets, cost };
  });
  const order = new Map(FASTENERS.map((f, i) => [f.id, i]));
  const fasteners = [...fastenerMap.values()]
    .sort((a, b) => (order.get(a.spec.id) ?? 0) - (order.get(b.spec.id) ?? 0))
    .map((r) => {
      const p = packsFor(r.spec, r.count);
      return { ...r, packs: p.packs, pieces: p.pieces, costEur: Math.round(p.pieces * r.spec.priceEach * 100) / 100 };
    });
  return { rows, fasteners, totalWeightKgEstimated: total, materialAreas };
}

const num = (v: number, d = 1) => v.toLocaleString("de-DE", { maximumFractionDigits: d, minimumFractionDigits: 0, useGrouping: false });

function csvCell(s: string): string {
  return /[;"\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/** CSV für Excel (deutsches Gebietsschema): Semikolon, Dezimalkomma, UTF-8 mit BOM. */
export function bomToCsv(bom: BomSummary, projectName: string): string {
  const head = [tr("Bauteilnummern"), tr("Bezeichnung"), tr("Länge [mm]"), tr("Breite [mm]"), tr("Stärke [mm]"), tr("Material"), tr("Anzahl"), tr("Kantenbearbeitung"), tr("Zuschnitt"), tr("Baugruppe"), tr("Kategorie"), tr("Gewicht gesamt [kg] (GESCHÄTZT)")];
  const lines = [head.join(";")];
  for (const r of bom.rows) {
    lines.push(
      [
        r.partNos.join(" "),
        r.name,
        num(r.length),
        num(r.width),
        num(r.thickness),
        r.materialName,
        String(r.count),
        r.edges,
        r.shape,
        r.assembly,
        r.category === "panel" ? tr("Platte") : r.category === "hardware" ? tr("Beschlag") : tr("Körper"),
        num(r.weightKgEstimated, 2),
      ]
        .map(csvCell)
        .join(";"),
    );
  }
  if (bom.fasteners.length) {
    lines.push("");
    lines.push([tr("Schrauben, Nieten & Befestiger"), "Norm/Bauform", tr("Ausführung"), tr("Anzahl gesetzt"), tr("Kaufempfehlung [Stück]"), tr("Packungen"), tr("Richtpreis [€] (GESCHÄTZT)"), tr("Sitzt in"), tr("Bauteilnummern")].join(";"));
    for (const f of bom.fasteners) {
      lines.push(
        [f.spec.label, f.spec.norm, FINISH_LABEL[f.spec.finish], String(f.count), String(f.pieces), `${f.packs} × ${f.spec.pack}`, num(f.costEur, 2), f.where.join(", "), f.partNos.join(" ")]
          .map(csvCell)
          .join(";"),
      );
    }
  }
  lines.push("");
  lines.push(tr("Projekt;{0}", csvCell(projectName)));
  lines.push(tr("Gesamtgewicht Einbauten [kg] (GESCHÄTZT aus Richtdichten);{0}", num(bom.totalWeightKgEstimated, 2)));
  return "﻿" + lines.join("\r\n") + "\r\n";
}
