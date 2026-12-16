import type { Axis, PanelCut, PanelCutHole, PanelCutPoint, PartNode, Vec3 } from "./model";
import { tr } from "./i18n";

/**
 * Freier Zuschnitt von Platten: Kontur (Polygon mit Eckradien) und Ausschnitte in der Plattenebene.
 * Plattenebene (u, v) je Stärkenachse – passend zu den Skizzenebenen:
 *   Stärke Z (liegend):      u = X, v = Y
 *   Stärke X (an der Wand):  u = Y, v = Z
 *   Stärke Y (quer stehend): u = X, v = Z
 * Die Kontur liegt immer im Rechteck [0, Breite] × [0, Höhe] der Plattenebene (Hüllmaß = size).
 */

export interface UV {
  u: number;
  v: number;
}

export function planeAxes(thicknessAxis: Axis): [Axis, Axis] {
  return thicknessAxis === "z" ? ["x", "y"] : thicknessAxis === "x" ? ["y", "z"] : ["x", "z"];
}

/** Breite (u) und Höhe (v) der Plattenebene */
export function planeSize(p: Pick<PartNode, "size" | "thicknessAxis">): { w: number; h: number } {
  const [a, b] = planeAxes(p.thicknessAxis);
  return { w: p.size[a], h: p.size[b] };
}

export function rectOutline(w: number, h: number, r = 0): PanelCutPoint[] {
  const pt = (u: number, v: number): PanelCutPoint => (r > 0 ? { u, v, r } : { u, v });
  return [pt(0, 0), pt(w, 0), pt(w, h), pt(0, h)];
}

/** Ist die Kontur nur das volle Rechteck ohne Radien und Ausschnitte? Dann ist kein Zuschnitt nötig. */
export function isPlainRect(cut: PanelCut, w: number, h: number): boolean {
  if (cut.holes?.length) return false;
  if (cut.outline.length !== 4) return false;
  if (cut.outline.some((p) => (p.r ?? 0) > 0)) return false;
  const corners = [
    [0, 0],
    [w, 0],
    [w, h],
    [0, h],
  ];
  return corners.every(([u, v]) => cut.outline.some((p) => Math.abs(p.u - u!) < 0.01 && Math.abs(p.v - v!) < 0.01));
}

function signedArea(pts: UV[]): number {
  let a = 0;
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i]!;
    const q = pts[(i + 1) % pts.length]!;
    a += p.u * q.v - q.u * p.v;
  }
  return a / 2;
}

/** Punkte gegen den Uhrzeigersinn (positive Fläche) */
export function ccw<T extends UV>(pts: T[]): T[] {
  return signedArea(pts) < 0 ? [...pts].reverse() : pts;
}

/** Bogen um c von Winkel a0 nach a0+da in Schritten von höchstens ~5° */
function arc(c: UV, r: number, a0: number, da: number, out: UV[]) {
  const n = Math.max(2, Math.ceil(Math.abs(da) / (Math.PI / 36)));
  for (let k = 0; k <= n; k++) {
    const a = a0 + (da * k) / n;
    out.push({ u: c.u + r * Math.cos(a), v: c.v + r * Math.sin(a) });
  }
}

/** Größter Radius, der an Ecke i passt (halbe Länge der kürzeren Nachbarkante) */
export function maxRadiusAt(pts: PanelCutPoint[], i: number): number {
  const n = pts.length;
  const p0 = pts[(i - 1 + n) % n]!;
  const p1 = pts[i]!;
  const p2 = pts[(i + 1) % n]!;
  const l1 = Math.hypot(p0.u - p1.u, p0.v - p1.v);
  const l2 = Math.hypot(p2.u - p1.u, p2.v - p1.v);
  const d1 = { u: (p0.u - p1.u) / (l1 || 1), v: (p0.v - p1.v) / (l1 || 1) };
  const d2 = { u: (p2.u - p1.u) / (l2 || 1), v: (p2.v - p1.v) / (l2 || 1) };
  const cos = Math.max(-1, Math.min(1, d1.u * d2.u + d1.v * d2.v));
  const theta = Math.acos(cos);
  if (theta < 1e-3 || theta > Math.PI - 1e-3) return 0;
  return (Math.min(l1, l2) / 2) * Math.tan(theta / 2);
}

/** Kontur mit ausgerundeten Ecken als feines Polygon (für 3D, Fläche, Schablone) */
export function flattenOutline(points: PanelCutPoint[]): UV[] {
  const pts = ccw(points);
  const n = pts.length;
  const out: UV[] = [];
  for (let i = 0; i < n; i++) {
    const p0 = pts[(i - 1 + n) % n]!;
    const p1 = pts[i]!;
    const p2 = pts[(i + 1) % n]!;
    const r0 = Math.min(p1.r ?? 0, maxRadiusAt(pts, i));
    if (!(r0 > 0.05)) {
      out.push({ u: p1.u, v: p1.v });
      continue;
    }
    const l1 = Math.hypot(p0.u - p1.u, p0.v - p1.v);
    const l2 = Math.hypot(p2.u - p1.u, p2.v - p1.v);
    const d1 = { u: (p0.u - p1.u) / l1, v: (p0.v - p1.v) / l1 };
    const d2 = { u: (p2.u - p1.u) / l2, v: (p2.v - p1.v) / l2 };
    const theta = Math.acos(Math.max(-1, Math.min(1, d1.u * d2.u + d1.v * d2.v)));
    const t = r0 / Math.tan(theta / 2);
    const bis = { u: d1.u + d2.u, v: d1.v + d2.v };
    const bl = Math.hypot(bis.u, bis.v) || 1;
    const dc = r0 / Math.sin(theta / 2);
    const c = { u: p1.u + (bis.u / bl) * dc, v: p1.v + (bis.v / bl) * dc };
    const A = { u: p1.u + d1.u * t, v: p1.v + d1.v * t };
    const B = { u: p1.u + d2.u * t, v: p1.v + d2.v * t };
    const a0 = Math.atan2(A.v - c.v, A.u - c.u);
    let da = Math.atan2(B.v - c.v, B.u - c.u) - a0;
    while (da > Math.PI) da -= 2 * Math.PI;
    while (da < -Math.PI) da += 2 * Math.PI;
    arc(c, r0, a0, da, out);
  }
  // doppelte Nachbarpunkte entfernen
  return out.filter((p, i) => {
    const q = out[(i + 1) % out.length]!;
    return Math.hypot(p.u - q.u, p.v - q.v) > 1e-4;
  });
}

/** Ausschnitt als Polygon (gegen den Uhrzeigersinn) */
export function holePolygon(h: PanelCutHole): UV[] {
  if (h.kind === "circle") {
    const out: UV[] = [];
    const r = h.w / 2;
    const n = Math.max(24, Math.ceil(r / 2));
    for (let k = 0; k < n; k++) {
      const a = (2 * Math.PI * k) / n;
      out.push({ u: h.u + r * Math.cos(a), v: h.v + r * Math.sin(a) });
    }
    return out;
  }
  const u0 = h.u - h.w / 2;
  const v0 = h.v - h.h / 2;
  return flattenOutline(rectOutline(h.w, h.h, h.r ?? 0).map((p) => ({ ...p, u: p.u + u0, v: p.v + v0 })));
}

export function polygonArea(pts: UV[]): number {
  return Math.abs(signedArea(pts));
}

/** Nettofläche der Platte in mm² (Kontur minus Ausschnitte) */
export function cutAreaMm2(cut: PanelCut): number {
  const outer = polygonArea(flattenOutline(cut.outline));
  const holes = (cut.holes ?? []).reduce((s, h) => s + polygonArea(holePolygon(h)), 0);
  return Math.max(0, outer - holes);
}

/** Flächenanteil gegenüber dem Hüllrechteck (für Gewicht/Kosten) */
export function areaFactor(p: Pick<PartNode, "size" | "thicknessAxis" | "cut">): number {
  if (!p.cut) return 1;
  const { w, h } = planeSize(p);
  if (w <= 0 || h <= 0) return 1;
  return Math.min(1, cutAreaMm2(p.cut) / (w * h));
}

/** Umfang der Kontur in mm (z. B. für Kantenband) */
export function outlineLength(cut: PanelCut): number {
  const f = flattenOutline(cut.outline);
  let s = 0;
  for (let i = 0; i < f.length; i++) {
    const p = f[i]!;
    const q = f[(i + 1) % f.length]!;
    s += Math.hypot(q.u - p.u, q.v - p.v);
  }
  return s;
}

/** Hüllrechteck der Kontur */
export function outlineBounds(points: UV[]): { u0: number; v0: number; u1: number; v1: number } {
  const us = points.map((p) => p.u);
  const vs = points.map((p) => p.v);
  return { u0: Math.min(...us), v0: Math.min(...vs), u1: Math.max(...us), v1: Math.max(...vs) };
}

/** Verschiebt Kontur und Ausschnitte so, dass das Hüllrechteck bei (0,0) beginnt. Liefert Verschiebung und neues Hüllmaß. */
export function normalizeCut(cut: PanelCut): { cut: PanelCut; du: number; dv: number; w: number; h: number } {
  const b = outlineBounds(flattenOutline(cut.outline));
  const du = b.u0;
  const dv = b.v0;
  const r = (x: number) => Math.round(x * 100) / 100;
  return {
    cut: {
      outline: cut.outline.map((p) => ({ ...p, u: r(p.u - du), v: r(p.v - dv) })),
      ...(cut.holes?.length ? { holes: cut.holes.map((h) => ({ ...h, u: r(h.u - du), v: r(h.v - dv) })) } : {}),
    },
    du,
    dv,
    w: r(b.u1 - b.u0),
    h: r(b.v1 - b.v0),
  };
}

/** Kontur proportional an ein neues Hüllmaß anpassen (beim Ändern der Plattenmaße) */
export function scaleCut(cut: PanelCut, sx: number, sy: number): PanelCut {
  const s = Math.min(sx, sy);
  return {
    outline: cut.outline.map((p) => ({ ...p, u: p.u * sx, v: p.v * sy })),
    ...(cut.holes?.length
      ? {
          holes: cut.holes.map((h) =>
            h.kind === "circle" ? { ...h, u: h.u * sx, v: h.v * sy, w: h.w * s, h: h.w * s } : { ...h, u: h.u * sx, v: h.v * sy, w: h.w * sx, h: h.h * sy },
          ),
        }
      : {}),
  };
}

/** Lokaler Versatz (Bauteilsystem) für eine Verschiebung in der Plattenebene */
export function planeOffset(thicknessAxis: Axis, du: number, dv: number): Vec3 {
  const [a, b] = planeAxes(thicknessAxis);
  const o: Vec3 = { x: 0, y: 0, z: 0 };
  o[a] += du;
  o[b] += dv;
  return o;
}

/** Schneiden sich zwei Kanten der Kontur (ungültige, verdrehte Form)? */
export function selfIntersects(points: UV[]): boolean {
  const n = points.length;
  const cross = (a: UV, b: UV, c: UV) => (b.u - a.u) * (c.v - a.v) - (b.v - a.v) * (c.u - a.u);
  for (let i = 0; i < n; i++) {
    const a = points[i]!;
    const b = points[(i + 1) % n]!;
    for (let j = i + 2; j < n; j++) {
      if (i === 0 && j === n - 1) continue;
      const c = points[j]!;
      const d = points[(j + 1) % n]!;
      const d1 = cross(a, b, c);
      const d2 = cross(a, b, d);
      const d3 = cross(c, d, a);
      const d4 = cross(c, d, b);
      if (d1 * d2 < -1e-9 && d3 * d4 < -1e-9) return true;
    }
  }
  return false;
}

/** Punkt im Polygon (Strahlverfahren) */
export function pointInPolygon(p: UV, poly: UV[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i]!;
    const b = poly[j]!;
    if (a.v > p.v !== b.v > p.v && p.u < ((b.u - a.u) * (p.v - a.v)) / (b.v - a.v) + a.u) inside = !inside;
  }
  return inside;
}

/** Prüft die Form und liefert verständliche Hinweise (leer = in Ordnung) */
export function validateCut(cut: PanelCut): string[] {
  const msgs: string[] = [];
  if (cut.outline.length < 3) msgs.push(tr("Die Kontur braucht mindestens 3 Ecken."));
  const flat = flattenOutline(cut.outline);
  if (selfIntersects(cut.outline) || selfIntersects(flat)) msgs.push(tr("Die Kontur überkreuzt sich – Ecken anders anordnen."));
  for (const h of cut.holes ?? []) {
    const poly = holePolygon(h);
    if (!poly.every((q) => pointInPolygon(q, flat))) msgs.push(tr("Ausschnitt {0} liegt nicht ganz in der Platte.", h.kind === "circle" ? `Ø ${Math.round(h.w)} mm` : `${Math.round(h.w)} × ${Math.round(h.h)} mm`));
  }
  return msgs;
}

/** Kurzbeschreibung für Stückliste/Zuschnitt, z. B. „Kontur 6 Ecken, R 80, 1 Ausschnitt“ */
export function describeCut(cut: PanelCut | undefined): string {
  if (!cut) return tr("Rechteck");
  const parts = [tr("Kontur {0} Ecken", cut.outline.length)];
  const radii = [...new Set(cut.outline.map((p) => Math.round(p.r ?? 0)).filter((r) => r > 0))].sort((a, b) => a - b);
  if (radii.length) parts.push(`R ${radii.join("/")}`);
  const nh = cut.holes?.length ?? 0;
  if (nh) parts.push(tr("{0} Ausschnitt{1}", nh, nh > 1 ? "e" : ""));
  return parts.join(", ");
}

/* ---------------- Vorlagen ---------------- */

export type CutTemplateId = "rect" | "rounded" | "chamfer" | "notch" | "slope" | "field";

export const CUT_TEMPLATES: { id: CutTemplateId; label: string; hint: string }[] = [
  { id: "rect", label: tr("Rechteck"), hint: tr("volle Platte") },
  { id: "rounded", label: tr("Ecken rund"), hint: tr("alle Ecken mit Radius") },
  { id: "chamfer", label: tr("Ecke schräg"), hint: tr("eine Ecke abgeschrägt") },
  { id: "notch", label: tr("Ausklinkung"), hint: tr("L-Form, z. B. um Radkasten oder Säule") },
  { id: "slope", label: tr("Schräge oben"), hint: tr("Trapez, z. B. Dacheinzug") },
  { id: "field", label: tr("Wandfeld"), hint: tr("Rechteck mit großen Radien wie die Prägung im Blech") },
];

export function templateCut(id: CutTemplateId, w: number, h: number, opt: { r?: number; a?: number; b?: number } = {}): PanelCut {
  const a = Math.min(opt.a ?? Math.round(Math.min(w, h) / 3), w - 1, h - 1);
  const b = Math.min(opt.b ?? a, w - 1, h - 1);
  switch (id) {
    case "rect":
      return { outline: rectOutline(w, h) };
    case "rounded":
      return { outline: rectOutline(w, h, opt.r ?? 30) };
    case "field":
      return { outline: rectOutline(w, h, opt.r ?? Math.min(80, Math.min(w, h) / 2)) };
    case "chamfer":
      return { outline: [{ u: 0, v: 0 }, { u: w, v: 0 }, { u: w, v: h - b }, { u: w - a, v: h }, { u: 0, v: h }] };
    case "notch":
      return { outline: [{ u: 0, v: 0 }, { u: w - a, v: 0 }, { u: w - a, v: b }, { u: w, v: b }, { u: w, v: h }, { u: 0, v: h }] };
    case "slope":
      return { outline: [{ u: 0, v: 0 }, { u: w, v: 0 }, { u: w, v: h - b }, { u: 0, v: h }] };
  }
}

/** Liefert die Kontur eines Teils (auch für Platten ohne Zuschnitt: volles Rechteck) */
export function effectiveCut(p: Pick<PartNode, "size" | "thicknessAxis" | "cut">): PanelCut {
  const { w, h } = planeSize(p);
  return p.cut ?? { outline: rectOutline(w, h) };
}

/* ---------------- Export (Schablone) ---------------- */

const f1 = (v: number) => (Math.round(v * 10) / 10).toString();

/** SVG-Pfad (v nach oben, also in SVG gespiegelt) */
export function cutSvgPath(cut: PanelCut, h: number, ox = 0, oy = 0): string {
  const poly = (pts: UV[]) => pts.map((p, i) => `${i ? "L" : "M"}${f1(ox + p.u)} ${f1(oy + h - p.v)}`).join(" ") + " Z";
  return [poly(flattenOutline(cut.outline)), ...(cut.holes ?? []).map((x) => poly(holePolygon(x)))].join(" ");
}

export interface TemplatePiece {
  partNo: string;
  name: string;
  materialName: string;
  thickness: number;
  w: number;
  h: number;
  cut: PanelCut;
}

/** Schablonen aller Zuschnitte als SVG im Maßstab 1:1 (mm), untereinander angeordnet – zum Drucken oder für CNC/Laser */
export function templatesToSvg(pieces: TemplatePiece[], title: string): string {
  const gap = 40;
  const maxW = Math.max(200, ...pieces.map((p) => p.w)) + 2 * gap;
  let y = gap + 20;
  const items: string[] = [];
  for (const p of pieces) {
    items.push(`<text x="${gap}" y="${f1(y)}" font-family="sans-serif" font-size="9">${esc(`${p.partNo} ${p.name} – ${p.materialName} ${f1(p.thickness)} mm – ${f1(p.w)} × ${f1(p.h)} mm`)}</text>`);
    y += 8;
    items.push(`<path d="${cutSvgPath(p.cut, p.h, gap, y)}" fill="none" stroke="#000" stroke-width="0.3" fill-rule="evenodd"/>`);
    y += p.h + gap;
  }
  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${f1(maxW)}mm" height="${f1(y)}mm" viewBox="0 0 ${f1(maxW)} ${f1(y)}">
<title>${esc(title)}</title>
${items.join("\n")}
</svg>
`;
}

/** Schablonen als DXF (R12, mm, geschlossene Polylinien) – für CNC-Fräse oder Laser */
export function templatesToDxf(pieces: TemplatePiece[]): string {
  const out: string[] = ["0", "SECTION", "2", "HEADER", "9", "$INSUNITS", "70", "4", "0", "ENDSEC", "0", "SECTION", "2", "ENTITIES"];
  let oy = 0;
  for (const p of pieces) {
    const loops = [flattenOutline(p.cut.outline), ...(p.cut.holes ?? []).map(holePolygon)];
    const layer = p.partNo.replace(/[^A-Za-z0-9_-]/g, "_");
    for (const loop of loops) {
      out.push("0", "POLYLINE", "8", layer, "66", "1", "70", "1");
      for (const q of loop) out.push("0", "VERTEX", "8", layer, "10", f1(q.u), "20", f1(oy + q.v), "30", "0");
      out.push("0", "SEQEND", "8", layer);
    }
    out.push("0", "TEXT", "8", layer, "10", "0", "20", f1(oy - 15), "30", "0", "40", "8", "1", `${p.partNo} ${p.name}`.slice(0, 200));
    oy += p.h + 60;
  }
  out.push("0", "ENDSEC", "0", "EOF");
  return out.join("\r\n") + "\r\n";
}

function esc(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

/** Dreht Kontur und Ausschnitte um 90° (gegen den Uhrzeigersinn); w = bisherige Breite (u) */
export function rotateCut90(cut: PanelCut, w: number): PanelCut {
  return {
    outline: cut.outline.map((p) => ({ ...p, u: p.v, v: w - p.u })),
    ...(cut.holes?.length ? { holes: cut.holes.map((h) => ({ ...h, u: h.v, v: w - h.u, w: h.h, h: h.w })) } : {}),
  };
}

/* ---------------- Kollision: Zerlegung in Quader ---------------- */

function scanIntervals(loops: UV[][], v: number): [number, number][] {
  const xs: number[] = [];
  for (const loop of loops) {
    for (let i = 0; i < loop.length; i++) {
      const a = loop[i]!;
      const b = loop[(i + 1) % loop.length]!;
      if (a.v > v !== b.v > v) xs.push(a.u + ((v - a.v) / (b.v - a.v)) * (b.u - a.u));
    }
  }
  xs.sort((p, q) => p - q);
  const out: [number, number][] = [];
  for (let i = 0; i + 1 < xs.length; i += 2) out.push([xs[i]!, xs[i + 1]!]);
  return out;
}

function mergeIntervals(list: [number, number][]): [number, number][] {
  const s = [...list].sort((a, b) => a[0] - b[0]);
  const out: [number, number][] = [];
  for (const iv of s) {
    const last = out.at(-1);
    if (last && iv[0] <= last[1] + 1e-6) last[1] = Math.max(last[1], iv[1]);
    else out.push([iv[0], iv[1]]);
  }
  return out;
}

/**
 * Zerlegt eine zugeschnittene Platte in wenige achsparallele Quader (lokale Bauteilkoordinaten), damit die
 * Kollisionsprüfung die Kontur berücksichtigt (z. B. Ausklinkung über dem Radkasten). Leicht konservativ:
 * je Streifen wird die Vereinigung der Schnitte an Unter-, Mittel- und Oberkante genommen.
 */
export function cutBoxes(p: Pick<PartNode, "size" | "thicknessAxis" | "cut">, maxStrips = 24): { min: Vec3; size: Vec3 }[] {
  if (!p.cut) return [{ min: { x: 0, y: 0, z: 0 }, size: { ...p.size } }];
  const loops = [flattenOutline(p.cut.outline), ...(p.cut.holes ?? []).map(holePolygon)];
  const b = outlineBounds(loops[0]!);
  // Streifengrenzen: Höhen der Konturecken und Ausschnittränder, lange Abschnitte zusätzlich unterteilt
  const keys = new Set<number>([b.v0, b.v1]);
  for (const q of p.cut.outline) keys.add(Math.min(b.v1, Math.max(b.v0, q.v)));
  for (const h of p.cut.holes ?? []) for (const v of [h.v - h.h / 2, h.v + h.h / 2]) if (v > b.v0 && v < b.v1) keys.add(v);
  let cuts = [...keys].sort((x, y) => x - y).filter((v, i, a) => i === 0 || v - a[i - 1]! > 0.5);
  const target = Math.max(cuts.length - 1, Math.min(maxStrips, 12));
  const step = (b.v1 - b.v0) / target;
  const fine: number[] = [];
  for (let i = 0; i + 1 < cuts.length; i++) {
    const a = cuts[i]!;
    const c = cuts[i + 1]!;
    const n = Math.max(1, Math.min(6, Math.round((c - a) / step)));
    for (let k = 0; k < n; k++) fine.push(a + ((c - a) * k) / n);
  }
  fine.push(b.v1);
  cuts = fine.slice(0, maxStrips).concat(fine.length > maxStrips ? [b.v1] : []);
  const [ua, va] = planeAxes(p.thicknessAxis);
  const t = p.size[p.thicknessAxis];
  const out: { min: Vec3; size: Vec3 }[] = [];
  for (let i = 0; i + 1 < cuts.length; i++) {
    const a = cuts[i]!;
    const c = cuts[i + 1]!;
    const e = Math.min(0.01, (c - a) / 4);
    const ivs = mergeIntervals([...scanIntervals(loops, a + e), ...scanIntervals(loops, (a + c) / 2), ...scanIntervals(loops, c - e)]);
    for (const [u0, u1] of ivs) {
      if (u1 - u0 < 0.1) continue;
      const min: Vec3 = { x: 0, y: 0, z: 0 };
      const size: Vec3 = { x: 0, y: 0, z: 0 };
      min[ua] = u0;
      size[ua] = u1 - u0;
      min[va] = a;
      size[va] = c - a;
      min[p.thicknessAxis] = 0;
      size[p.thicknessAxis] = t;
      out.push({ min, size });
    }
  }
  return out.length ? out : [{ min: { x: 0, y: 0, z: 0 }, size: { ...p.size } }];
}
