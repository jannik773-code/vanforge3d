import { jsPDF } from "jspdf";
import type { CutGroup, CutPlan } from "../core/cutlist";
import { flattenOutline, holePolygon, rotateCut90 } from "../core/panelCut";
import type { BuildStep, HardwareRow } from "../core/instructions";
import { explodedDrawing, furnitureAssemblies, partsTable, stageDrawing, type IsoDrawing } from "../core/assembly";
import type { Project } from "../core/model";
import { electricsParts, safetyNotes } from "../core/electrics";
import { chosenDevices } from "../core/electricDevices";
import type { PowerResult } from "../core/power";
import { cableText, fuseText } from "../core/schematic";
import type { RegCheck } from "../core/registration";
import type { WeightResult } from "../core/weight";
import { numberLocale, tr } from "../core/i18n";

/**
 * PDF-Erzeugung (A4) ohne Druckdialog – funktioniert in Desktop-App, Browser und eingebettet.
 * Die PDF-Standardschrift kennt nur WinAnsi-Zeichen; andere Zeichen werden ersetzt.
 */

const MAP: Record<string, string> = { "κ": "k", "→": "->", "←": "<-", "≥": ">=", "≤": "<=", "≈": "ca.", "₄": "4", "₂": "2", "☀": "", "☾": "", "✓": "OK", "✗": "X", "•": "-", "−": "-", " ": " ", " ": " " };
const WINANSI_EXTRA = "€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ";

export function pdfSafe(s: string): string {
  let out = "";
  for (const ch of s) {
    if (MAP[ch] !== undefined) out += MAP[ch];
    else if (ch.charCodeAt(0) <= 0xff || WINANSI_EXTRA.includes(ch)) out += ch;
    else out += "?";
  }
  return out;
}

const fmt = (v: number, d = 1) => v.toLocaleString(numberLocale(), { maximumFractionDigits: d });

class Writer {
  doc: jsPDF;
  y = 18;
  readonly left = 16;
  pageW: number;
  pageH: number;

  constructor(orientation: "portrait" | "landscape" = "portrait") {
    this.doc = new jsPDF({ unit: "mm", format: "a4", orientation, compress: true });
    this.pageW = orientation === "portrait" ? 210 : 297;
    this.pageH = orientation === "portrait" ? 297 : 210;
  }

  get width() {
    return this.pageW - 2 * this.left;
  }

  ensure(h: number) {
    if (this.y + h > this.pageH - 16) this.newPage();
  }

  newPage(orientation: "portrait" | "landscape" = "portrait") {
    this.doc.addPage("a4", orientation);
    this.pageW = orientation === "portrait" ? 210 : 297;
    this.pageH = orientation === "portrait" ? 297 : 210;
    this.y = 18;
  }

  h1(t: string) {
    this.ensure(14);
    this.doc.setFont("helvetica", "bold").setFontSize(18).setTextColor(20, 30, 45);
    this.doc.text(pdfSafe(t), this.left, this.y);
    this.y += 9;
  }

  h2(t: string) {
    this.ensure(12);
    this.y += 2;
    this.doc.setFont("helvetica", "bold").setFontSize(13).setTextColor(20, 30, 45);
    const lines = this.doc.splitTextToSize(pdfSafe(t), this.width) as string[];
    this.doc.text(lines, this.left, this.y);
    this.y += 6 * lines.length;
    this.doc.setDrawColor(200, 205, 212).line(this.left, this.y - 3.5, this.left + this.width, this.y - 3.5);
  }

  h3(t: string) {
    this.ensure(9);
    this.doc.setFont("helvetica", "bold").setFontSize(10.5).setTextColor(40, 50, 65);
    this.doc.text(pdfSafe(t), this.left, this.y);
    this.y += 5;
  }

  p(t: string, o: { size?: number; color?: [number, number, number]; bullet?: boolean; bold?: boolean } = {}) {
    const size = o.size ?? 9.5;
    this.doc.setFont("helvetica", o.bold ? "bold" : "normal").setFontSize(size).setTextColor(...(o.color ?? [30, 35, 45]));
    const indent = o.bullet ? 4 : 0;
    const lines = this.doc.splitTextToSize(pdfSafe(t), this.width - indent) as string[];
    const lh = size * 0.42;
    for (let i = 0; i < lines.length; i++) {
      this.ensure(lh + 1);
      if (o.bullet && i === 0) this.doc.text("-", this.left, this.y);
      this.doc.text(lines[i]!, this.left + indent, this.y);
      this.y += lh;
    }
    this.y += 1.2;
  }

  /** Tabelle mit festen Spaltenbreiten (Anteile), Zeilenumbruch in Zellen */
  table(head: string[], rows: string[][], widths: number[], o: { alignRight?: number[] } = {}) {
    const total = widths.reduce((s, w) => s + w, 0);
    const ws = widths.map((w) => (w / total) * this.width);
    const size = 8;
    const lh = size * 0.42;
    const drawRow = (cells: string[], bold: boolean) => {
      this.doc.setFont("helvetica", bold ? "bold" : "normal").setFontSize(size);
      const split = cells.map((c, i) => this.doc.splitTextToSize(pdfSafe(c), ws[i]! - 2) as string[]);
      const h = Math.max(...split.map((s) => s.length)) * lh + 2;
      if (this.y + h > this.pageH - 16) {
        this.newPage(this.pageW > 250 ? "landscape" : "portrait");
        if (!bold) drawRow(head, true);
        this.doc.setFont("helvetica", "normal").setFontSize(size);
      }
      if (bold) {
        this.doc.setFillColor(236, 239, 243).rect(this.left, this.y - lh, this.width, h, "F");
      }
      let x = this.left;
      split.forEach((lines, i) => {
        const right = o.alignRight?.includes(i);
        this.doc.setTextColor(30, 35, 45);
        lines.forEach((l, k) => this.doc.text(l, right ? x + ws[i]! - 1 : x + 1, this.y + k * lh, right ? { align: "right" } : undefined));
        x += ws[i]!;
      });
      this.y += h;
      this.doc.setDrawColor(225, 228, 233).line(this.left, this.y - lh + 0.2, this.left + this.width, this.y - lh + 0.2);
    };
    this.ensure(12);
    drawRow(head, true);
    for (const r of rows) drawRow(r, false);
    this.y += 3;
  }

  footer(title: string) {
    const n = this.doc.getNumberOfPages();
    for (let i = 1; i <= n; i++) {
      this.doc.setPage(i);
      const w = this.doc.internal.pageSize.getWidth();
      const h = this.doc.internal.pageSize.getHeight();
      this.doc.setFont("helvetica", "normal").setFontSize(7.5).setTextColor(130, 136, 145);
      this.doc.text(pdfSafe(tr("{0} · VanForge 3D", title)), this.left, h - 8);
      this.doc.text(tr("Seite {0} / {1}", i, n), w - this.left, h - 8, { align: "right" });
    }
  }
}

const STATUS_TXT: Record<RegCheck["status"], string> = { ok: tr("erfüllt"), fail: "fehlt", check: tr("prüfen") };

const PALETTE: [number, number, number][] = [
  [226, 199, 156],
  [205, 220, 236],
  [214, 232, 205],
  [240, 214, 214],
  [229, 220, 240],
  [243, 230, 196],
];

/** Zeichnet die Zuschnittpläne einer Materialgruppe (je Platte eine Querseite). */
function drawCutGroup(w: Writer, g: CutGroup) {
  for (const s of g.sheets) {
    w.newPage("landscape");
    w.h2(tr("{0} {1} mm – Platte {2} von {3} ({4} × {5} mm, Ausnutzung {6} %)", g.materialName, fmt(g.thickness), s.index, g.sheets.length, fmt(g.sheetLength, 0), fmt(g.sheetWidth, 0), fmt(s.yieldPct, 0)));
    const maxW = w.width;
    const maxH = w.pageH - w.y - 24;
    const k = Math.min(maxW / g.sheetLength, maxH / g.sheetWidth);
    const x0 = w.left;
    const y0 = w.y;
    const doc = w.doc;
    doc.setDrawColor(90, 95, 105).setFillColor(247, 248, 250).rect(x0, y0, g.sheetLength * k, g.sheetWidth * k, "FD");
    const groups = [...new Set(s.placements.map((p) => p.piece.assembly))];
    s.placements.forEach((pl) => {
      const c = PALETTE[groups.indexOf(pl.piece.assembly) % PALETTE.length]!;
      if (pl.piece.cut) {
        // Freier Zuschnitt: Hüllrechteck gestrichelt, Kontur und Ausschnitte als Linienzug
        doc.setDrawColor(150, 155, 165).setLineDashPattern([1, 1], 0).rect(x0 + pl.x * k, y0 + pl.y * k, pl.w * k, pl.h * k, "S").setLineDashPattern([], 0);
        const cut = pl.rotated ? rotateCut90(pl.piece.cut, pl.piece.length) : pl.piece.cut;
        const loops = [flattenOutline(cut.outline), ...(cut.holes ?? []).map(holePolygon)];
        loops.forEach((loop, li) => {
          const pts = loop.map((q) => [x0 + (pl.x + q.u) * k, y0 + (pl.y + pl.h - q.v) * k] as [number, number]);
          const segs = pts.slice(1).map((q, i) => [q[0] - pts[i]![0], q[1] - pts[i]![1]]);
          segs.push([pts[0]![0] - pts.at(-1)![0], pts[0]![1] - pts.at(-1)![1]]);
          if (li === 0) doc.setFillColor(...c);
          else doc.setFillColor(255, 255, 255);
          doc.setDrawColor(60, 65, 75).lines(segs, pts[0]![0], pts[0]![1], [1, 1], "FD", true);
        });
      } else doc.setFillColor(...c).setDrawColor(60, 65, 75).rect(x0 + pl.x * k, y0 + pl.y * k, pl.w * k, pl.h * k, "FD");
      const label = `${pl.piece.partNo}  ${fmt(pl.piece.length)} × ${fmt(pl.piece.width)}${pl.rotated ? " (gedreht)" : ""}`;
      const fs = Math.max(4.5, Math.min(8, (pl.h * k) / 2.2));
      doc.setFont("helvetica", "normal").setFontSize(fs).setTextColor(25, 30, 40);
      const lines = doc.splitTextToSize(pdfSafe(label), Math.max(6, pl.w * k - 2)) as string[];
      if (pl.h * k > fs * 0.4 + 1) doc.text(lines.slice(0, Math.max(1, Math.floor((pl.h * k - 1) / (fs * 0.42)))), x0 + pl.x * k + 1, y0 + pl.y * k + fs * 0.42 + 0.5);
    });
    doc.setDrawColor(110, 115, 125).setLineDashPattern([2, 1.2], 0);
    for (const o of s.offcuts) {
      doc.rect(x0 + o.x * k, y0 + o.y * k, o.w * k, o.h * k, "S");
      if (o.w * k > 22 && o.h * k > 5) doc.setFont("helvetica", "italic").setFontSize(6.5).setTextColor(110, 115, 125).text(pdfSafe(tr("Rest {0} × {1}", fmt(o.w, 0), fmt(o.h, 0))), x0 + o.x * k + 1.5, y0 + o.y * k + 3.5);
    }
    doc.setLineDashPattern([], 0);
    w.y = y0 + g.sheetWidth * k + 6;
    w.p(tr("Legende Farben = Baugruppen: {0}. Maße in mm, Lage ab Plattenecke inkl. Besäumung.", groups.join(" · ")), { size: 7.5, color: [100, 105, 115] });
  }
}

export function cutPlanSection(w: Writer, plan: CutPlan, title = tr("Zuschnittliste")) {
  w.h2(title);
  w.p(tr("Schnittfuge {0} mm, Besäumung {1} mm umlaufend, Maserung {2}.", fmt(plan.kerf), fmt(plan.trim), plan.respectGrain ? tr("beachtet (Länge = Maserrichtung)") : tr("nicht beachtet")));
  w.table(
    [tr("Material"), tr("Stärke"), tr("Platten"), tr("Ausnutzung"), tr("Verschnitt"), tr("Kosten")],
    plan.groups.map((g) => {
      const used = g.sheets.reduce((s, x) => s + x.usedM2, 0);
      return [g.materialName, `${fmt(g.thickness)} mm`, `${g.sheets.length} × ${fmt(g.sheetLength, 0)} × ${fmt(g.sheetWidth, 0)}`, `${fmt(g.areaM2 ? (used / g.areaM2) * 100 : 0, 0)} %`, `${fmt(g.wasteM2, 2)} m²`, g.costEur != null ? `${fmt(g.costEur, 0)} €` : "–"];
    }),
    [4, 1.3, 3, 1.5, 1.5, 1.3],
  );
  for (const g of plan.groups) {
    w.h3(`${g.materialName} ${fmt(g.thickness)} mm`);
    w.table(
      [tr("Nr."), tr("Bezeichnung"), tr("Länge"), tr("Breite"), tr("Kanten"), tr("Zuschnitt"), tr("Baugruppe"), tr("Platte")],
      g.pieces.map((p) => {
        const sheet = g.sheets.find((s) => s.placements.some((pl) => pl.piece === p));
        return [p.partNo, tr(p.name), fmt(p.length), fmt(p.width), p.edges, p.shape, p.assembly, sheet ? String(sheet.index) : tr("ZU GROSS")];
      }),
      [1.3, 3.4, 1.1, 1.1, 1.6, 2.4, 2.8, 0.9],
      { alignRight: [2, 3] },
    );
  }
  if (plan.unplanned.length) {
    w.h3(tr("Ohne Plattenformat (Massivholz/Leisten) – als Liste"));
    w.table([tr("Nr."), tr("Bezeichnung"), tr("Länge"), tr("Breite"), tr("Stärke"), tr("Baugruppe")], plan.unplanned.map((p) => [p.partNo, tr(p.name), fmt(p.length), fmt(p.width), fmt(p.thickness), p.assembly]), [1.3, 4, 1.2, 1.2, 1.2, 3.5], { alignRight: [2, 3, 4] });
  }
  for (const g of plan.groups) drawCutGroup(w, g);
}

export function cutPlanPdf(plan: CutPlan, projectName: string): Blob {
  const w = new Writer();
  w.h1(tr("Zuschnitt: {0}", projectName));
  w.p(tr("Erstellt am {0} mit VanForge 3D.", new Date().toLocaleDateString(numberLocale())), { color: [100, 105, 115] });
  cutPlanSection(w, plan);
  w.footer(tr("Zuschnitt {0}", projectName));
  return w.doc.output("blob");
}

export interface InstructionsInput {
  projectName: string;
  vehicle: string;
  steps: BuildStep[];
  weight: WeightResult;
  power: PowerResult;
  registration: RegCheck[];
  cut: CutPlan;
  /** With the project, the manual adds exploded views and assembly steps per piece of furniture. */
  project?: Project;
  hardware?: HardwareRow[];
}

const hexRgb = (hex: string): [number, number, number] => {
  const n = Number.parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
};

/** Draws an isometric drawing into the box (x, y, w, h) in mm, centred and scaled to fit. */
export function drawIso(doc: jsPDF, d: IsoDrawing, x: number, y: number, w: number, h: number): void {
  const dw = d.maxX - d.minX || 1;
  const dh = d.maxY - d.minY || 1;
  const k = Math.min(w / dw, h / dh);
  const ox = x + (w - dw * k) / 2 - d.minX * k;
  const oy = y + (h - dh * k) / 2 - d.minY * k;
  doc.setLineWidth(0.12);
  for (const f of d.faces) {
    if (f.state === "ghost") continue;
    const pts = f.pts.map(([px, py]) => [ox + px * k, oy + py * k] as [number, number]);
    const segs = pts.slice(1).map((q, i) => [q[0] - pts[i]![0], q[1] - pts[i]![1]]);
    doc.setFillColor(...hexRgb(f.fill)).setDrawColor(45, 50, 58);
    doc.lines(segs, pts[0]![0], pts[0]![1], [1, 1], "FD", true);
  }
  const r = Math.max(2, Math.min(3.2, Math.max(dw, dh) * k * 0.025));
  for (const b of d.balloons) {
    const ax = ox + b.ax * k;
    const ay = oy + b.ay * k;
    const bx = ox + b.x * k;
    const by = oy + b.y * k;
    doc.setDrawColor(45, 50, 58).setLineWidth(0.15).line(ax, ay, bx, by);
    doc.setFillColor(45, 50, 58).circle(ax, ay, 0.35, "F");
    doc.setFillColor(255, 255, 255).circle(bx, by, r, "FD");
    doc.setFont("helvetica", "bold").setFontSize(r * (b.text.length > 2 ? 2.3 : 2.8)).setTextColor(25, 30, 40);
    doc.text(b.text, bx, by + r * 0.35, { align: "center" });
  }
  doc.setLineWidth(0.2);
}

/** Manual part: per piece of furniture an exploded view with numbered parts, the parts table and the stages. */
function furnitureSection(w: Writer, project: Project) {
  const list = furnitureAssemblies(project);
  if (!list.length) return;
  for (const a of list) {
    w.newPage();
    w.h2(tr("Möbel: {0}", a.name));
    w.p(tr("Explosionszeichnung mit Positionsnummern ({0} Teile). Bauteilnummern (P-…) stehen in der Zuschnittliste und sollten mit Bleistift auf die Innenseiten geschrieben werden.", a.parts.length), { size: 8.5, color: [100, 105, 115] });
    const h = 118;
    drawIso(w.doc, explodedDrawing(project, a), w.left, w.y, w.width, h);
    w.y += h + 4;
    w.table(
      [tr("Pos."), tr("Bezeichnung"), tr("Anz."), tr("Maße (mm)"), tr("Material"), tr("Nr.")],
      partsTable(a).map((r) => [r.pos, r.name, String(r.count), r.dims, r.material, r.partNos]),
      [1, 3.4, 0.6, 2, 2.4, 2],
      { alignRight: [2] },
    );
    w.ensure(80);
    w.h3(tr("Montage in {0} Schritten", a.stages.length));
    const colW = (w.width - 6) / 2;
    const imgH = 58;
    for (let i = 0; i < a.stages.length; i += 2) {
      const pair = a.stages.slice(i, i + 2);
      const texts = pair.map((s) => w.doc.splitTextToSize(pdfSafe(s.text), colW) as string[]);
      const blockH = 6 + imgH + 2 + Math.max(...texts.map((t) => t.length)) * 3.4 + 4;
      w.ensure(blockH);
      pair.forEach((s, j) => {
        const x = w.left + j * (colW + 6);
        w.doc.setFont("helvetica", "bold").setFontSize(9.5).setTextColor(20, 30, 45);
        w.doc.text(pdfSafe(`${s.no}. ${s.title}`), x, w.y + 3);
        w.doc.setDrawColor(225, 228, 233).setFillColor(248, 249, 251).roundedRect(x, w.y + 5, colW, imgH, 2, 2, "FD");
        drawIso(w.doc, stageDrawing(project, a, s.no, { ghost: false }), x + 2, w.y + 7, colW - 4, imgH - 4);
        w.doc.setFont("helvetica", "normal").setFontSize(8).setTextColor(30, 35, 45);
        w.doc.text(texts[j]!, x, w.y + 6 + imgH + 4);
      });
      w.y += blockH;
    }
  }
}

const CABLE_NOTE = tr("Querschnitt nach Spannungsfall (Kupfer κ = 56) und Strombelastbarkeit; Sicherung ≥ 1,25 × Betriebsstrom und ≤ Belastbarkeit der Leitung. Länge = einfache Strecke, gerechnet wird Hin- und Rückleiter.");

const cableRows = (pw: PowerResult) => pw.cables.map((c) => [tr(c.label), `${fmt(c.currentA)} A`, `${fmt(c.lengthM)} m`, `${fmt(c.minAreaMm2, 2)} mm²`, cableText(c), fuseText(c), `${fmt(c.dropPct)} %`]);

export interface ElectricsPdfInput {
  projectName: string;
  power: PowerResult;
  /** Circuit diagram as a PNG data URL with its size in drawing units */
  diagram: { png: string; width: number; height: number } | null;
}

/** Circuit diagram (landscape), cable list, shopping list and safety rules of the installation. */
export function electricsPdf(d: ElectricsPdfInput): Blob {
  const w = new Writer("landscape");
  w.h1(tr("Schaltplan: {0}", d.projectName));
  w.p(tr("Planungshilfe, erstellt am {0} mit VanForge. Vor dem Bau die Handbücher der Geräte prüfen und die Anlage von einer Elektrofachkraft abnehmen lassen.", new Date().toLocaleDateString(numberLocale())), { size: 8.5, color: [140, 90, 10] });
  if (d.diagram) {
    const maxH = w.pageH - w.y - 18;
    const k = Math.min(w.width / d.diagram.width, maxH / d.diagram.height);
    w.doc.addImage(d.diagram.png, "PNG", w.left + (w.width - d.diagram.width * k) / 2, w.y, d.diagram.width * k, d.diagram.height * k);
  }
  w.newPage();
  w.h2(tr("Kabel und Sicherungen"));
  w.table([tr("Leitung"), tr("Strom"), tr("Länge"), tr("nötig"), tr("gewählt"), tr("Sicherung"), tr("Spannungsfall")], cableRows(d.power), [4.2, 1, 1, 1.2, 1.2, 1.2, 1.6], { alignRight: [1, 2, 3, 4, 5, 6] });
  w.p(CABLE_NOTE, { size: 8, color: [100, 105, 115] });
  const problems = d.power.issues.filter((i) => i.level !== "ok");
  if (problems.length) {
    w.h2(tr("Offene Punkte"));
    for (const i of problems) w.p(i.text, { bullet: true });
  }
  if (d.power.electrics) {
    w.h2(tr("Teileliste"));
    w.table([tr("Teil"), tr("Menge")], electricsParts(d.power.electrics, chosenDevices(d.power.electrics.system)).map((x) => [x.label, x.qty]), [5, 1]);
    w.h2(tr("Sicherheitsregeln"));
    for (const t of safetyNotes(d.power.electrics.system)) w.p(t, { bullet: true });
  }
  w.footer(tr("Schaltplan: {0}", d.projectName));
  return w.doc.output("blob");
}

export function instructionsPdf(d: InstructionsInput): Blob {
  const w = new Writer();
  w.h1(d.project ? tr("Ausbauhandbuch: {0}", d.projectName) : tr("Bauanleitung: {0}", d.projectName));
  w.p(tr("{0} · erstellt am {1} mit VanForge 3D", d.vehicle, new Date().toLocaleDateString(numberLocale())), { color: [100, 105, 115] });
  w.p(tr("Alle Mengen von Kleinteilen sind Schätzungen. Fahrzeugmaße mit Status GESCHÄTZT vor dem Zuschnitt am Fahrzeug messen. Diese Anleitung ersetzt keine fachgerechte Elektroinstallation und keine technische Abnahme."), { size: 8.5, color: [140, 90, 10] });

  w.h2(tr("Überblick"));
  const wt = d.weight;
  const rows: string[][] = [
    [tr("Einbauten (Möbel, Geräte)"), `${fmt(wt.buildKg, 0)} kg`],
    [tr("Dämmung und Verkleidung"), `${fmt(wt.layersKg, 0)} kg`],
    [tr("Beladung (Personen, Hund, Gepäck)"), `${fmt(wt.loadKg, 0)} kg`],
  ];
  if (wt.totalKg != null) rows.push([tr("Gesamtmasse fahrbereit"), tr("{0} kg von {1} kg", fmt(wt.totalKg, 0), fmt(wt.gvwKg ?? 0, 0))]);
  if (wt.remainingKg != null) rows.push([tr("Reserve bis zulässige Gesamtmasse"), `${fmt(wt.remainingKg, 0)} kg`]);
  if (wt.front.pct != null) rows.push([tr("Achslast vorne / hinten"), `${fmt(wt.front.kg, 0)} kg (${fmt(wt.front.pct, 0)} %) / ${fmt(wt.rear.kg, 0)} kg (${fmt(wt.rear.pct ?? 0, 0)} %)`]);
  const pw = d.power;
  rows.push([tr("Strombedarf pro Tag"), `${fmt(pw.dailyWh, 0)} Wh`]);
  rows.push([tr("Autarkie"), Number.isFinite(pw.autonomyDays) ? tr("{0} Tage (mit Solar), {1} Tage ohne Nachladen", fmt(pw.autonomyDays), fmt(pw.autonomyDaysNoCharge)) : tr("unbegrenzt bei {0} Sonnenstunden; ohne Nachladen {1} Tage", fmt(pw.settings.sunHours), fmt(pw.autonomyDaysNoCharge))]);
  rows.push([tr("Platten für den Zuschnitt"), d.cut.groups.map((g) => `${g.sheets.length} × ${g.materialName} ${fmt(g.thickness)} mm`).join(", ") || "–"]);
  w.table([tr("Größe"), tr("Wert")], rows, [2, 3]);

  w.h3(tr("Zulassungs-Check (Wohnmobil)"));
  w.table([tr("Prüfpunkt"), tr("Stand"), tr("Hinweis")], d.registration.map((c) => [`${c.title}${c.required ? "" : " (empf.)"}`, STATUS_TXT[c.status], c.detail]), [2.2, 0.9, 6]);

  for (const s of d.steps) {
    w.h2(tr("Schritt {0}: {1}", s.no, tr(s.title)));
    w.p(tr(s.phase), { size: 8, color: [100, 105, 115] });
    for (const t of s.text) w.p(t, { bullet: true });
    if (s.parts.length) w.table([tr("Bauteile"), tr("Anz."), tr("Maße (mm)"), tr("Material"), tr("Nr.")], s.parts.map((p) => [p.name, String(p.count), p.dims, p.material, p.partNos.join(", ")]), [3.4, 0.6, 2, 2.2, 2.6], { alignRight: [1] });
    if (s.hardware.length) w.table([tr("Kleinteile (geschätzt)"), tr("Menge")], s.hardware.map((h) => [h.label, h.qty]), [5, 1.6]);
  }

  if (d.project) furnitureSection(w, d.project);
  if (d.hardware?.length) {
    w.newPage();
    w.h2(tr("Schrauben- und Beschlägeliste"));
    w.p(tr("Gesetzte Befestiger und modellierte Beschläge mit genauer Anzahl; Verbrauchsmaterial je Bauschritt geschätzt (≈)."), { size: 8.5, color: [100, 105, 115] });
    w.table([tr("Teil"), tr("Menge"), tr("Wo")], d.hardware.map((h) => [`${tr(h.label)}${h.source === "estimated" ? " (≈)" : ""}`, h.qty, h.where]), [4.5, 2.2, 3.5]);
  }

  w.newPage();
  w.h2(tr("Anhang A: Leitungen und Sicherungen (12 V)"));
  w.table(
    [tr("Leitung"), tr("Strom"), tr("Länge"), tr("nötig"), tr("gewählt"), tr("Sicherung"), tr("Spannungsfall")],
    cableRows(pw),
    [4.2, 1, 1, 1.2, 1.2, 1.2, 1.6],
    { alignRight: [1, 2, 3, 4, 5, 6] },
  );
  w.p(CABLE_NOTE, { size: 8, color: [100, 105, 115] });

  w.newPage();
  cutPlanSection(w, d.cut, tr("Anhang B: Zuschnittliste"));
  w.footer(tr("Bauanleitung {0}", d.projectName));
  return w.doc.output("blob");
}
