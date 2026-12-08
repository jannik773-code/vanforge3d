import type { Vec3 } from "./model";

/**
 * Skizzen: Linien in Fahrzeugkoordinaten (mm) auf einer Zeichenebene.
 * Ebenen-Koordinaten (u, v): Boden/Höhe -> u = X, v = Y; Wände -> u = Y, v = Z.
 */
export type SketchPlaneKind = "floor" | "height" | "wallLeft" | "wallRight";
export type SketchTool = "line" | "free" | "rect";

export interface SketchPlane {
  kind: SketchPlaneKind;
  /** Lage der Ebene: Z (Boden/Höhe) bzw. X (Wände) in mm */
  offset: number;
}

export interface Sketch {
  id: string;
  name: string;
  kind: SketchTool;
  plane: SketchPlane;
  points: Vec3[];
  closed: boolean;
  color: string;
  visible: boolean;
}

export interface UV {
  u: number;
  v: number;
}

export function toUV(plane: SketchPlane, p: Vec3): UV {
  return plane.kind === "floor" || plane.kind === "height" ? { u: p.x, v: p.y } : { u: p.y, v: p.z };
}

export function fromUV(plane: SketchPlane, q: UV): Vec3 {
  return plane.kind === "floor" || plane.kind === "height" ? { x: q.u, y: q.v, z: plane.offset } : { x: plane.offset, y: q.u, z: q.v };
}

/** Normale der Ebene in Fahrzeugkoordinaten */
export function planeNormal(plane: SketchPlane): Vec3 {
  return plane.kind === "floor" || plane.kind === "height" ? { x: 0, y: 0, z: 1 } : { x: 1, y: 0, z: 0 };
}

const snapTo = (v: number, step: number) => (step > 0 ? Math.round(v / step) * step : v);

export interface SnapOptions {
  grid: number;
  /** Winkelraster in Grad (0 = frei) */
  angleStep: number;
  /** vorhandene Punkte (Ebene) für Punktfang */
  points: UV[];
  /** Fangradius für Punkte in mm */
  pointRadius: number;
}

export interface SnapResult {
  p: UV;
  kind: "point" | "angle" | "grid" | "free";
  length: number;
  angleDeg: number;
}

/**
 * Fang für das Lineal: 1. vorhandener Punkt, 2. Winkelraster ab Startpunkt mit Länge im Raster,
 * 3. Raster. Ohne Startpunkt: Punkt oder Raster.
 */
export function snapPoint(raw: UV, start: UV | null, o: SnapOptions): SnapResult {
  let best: UV | null = null;
  let bestD = o.pointRadius;
  for (const q of o.points) {
    const d = Math.hypot(q.u - raw.u, q.v - raw.v);
    if (d <= bestD) {
      bestD = d;
      best = q;
    }
  }
  const measure = (p: UV) => {
    if (!start) return { length: 0, angleDeg: 0 };
    const du = p.u - start.u;
    const dv = p.v - start.v;
    return { length: Math.hypot(du, dv), angleDeg: normAngle((Math.atan2(dv, du) * 180) / Math.PI) };
  };
  if (best) return { p: best, kind: "point", ...measure(best) };
  if (start && o.angleStep > 0) {
    const du = raw.u - start.u;
    const dv = raw.v - start.v;
    const len = snapTo(Math.hypot(du, dv), o.grid);
    const ang = snapTo((Math.atan2(dv, du) * 180) / Math.PI, o.angleStep);
    const p = pointAt(start, len, ang);
    return { p, kind: "angle", length: len, angleDeg: normAngle(ang) };
  }
  const p = { u: snapTo(raw.u, o.grid), v: snapTo(raw.v, o.grid) };
  return { p, kind: o.grid > 0 ? "grid" : "free", ...measure(p) };
}

export function pointAt(start: UV, length: number, angleDeg: number): UV {
  const a = (angleDeg * Math.PI) / 180;
  return { u: round3(start.u + Math.cos(a) * length), v: round3(start.v + Math.sin(a) * length) };
}

const round3 = (v: number) => Math.round(v * 1000) / 1000;

export function normAngle(a: number): number {
  let r = a % 360;
  if (r < 0) r += 360;
  return Math.round(r * 1000) / 1000;
}

/**
 * Eingetippte Werte: „1200“ (Länge in aktueller Richtung), „1200<45“ (Länge und Winkel),
 * beim Rechteck „600x400“ bzw. „600*400“ oder „600;400“. Dezimalkomma erlaubt.
 */
export function parseTyped(text: string): { length?: number; angle?: number; w?: number; h?: number } | null {
  const t = text.trim().replace(/,/g, ".");
  if (!t) return null;
  const rect = /^(-?\d+(?:\.\d+)?)\s*[x*;×]\s*(-?\d+(?:\.\d+)?)$/i.exec(t);
  if (rect) return { w: Number(rect[1]), h: Number(rect[2]) };
  const la = /^(\d+(?:\.\d+)?)(?:\s*<\s*(-?\d+(?:\.\d+)?))?$/.exec(t);
  if (la) return { length: Number(la[1]), ...(la[2] !== undefined ? { angle: Number(la[2]) } : {}) };
  return null;
}

/** Rechteck aus zwei Ecken (in der Ebene, achsparallel) als geschlossener Linienzug */
export function rectFromCorners(a: UV, b: UV): UV[] {
  return [a, { u: b.u, v: a.v }, b, { u: a.u, v: b.v }];
}

/** Freihandlinie ausdünnen: Punkte näher als minDist werden verworfen (Endpunkt bleibt). */
export function thinStroke(pts: UV[], minDist: number): UV[] {
  if (pts.length < 3) return pts.slice();
  const out: UV[] = [pts[0]!];
  for (let i = 1; i < pts.length - 1; i++) {
    const last = out[out.length - 1]!;
    if (Math.hypot(pts[i]!.u - last.u, pts[i]!.v - last.v) >= minDist) out.push(pts[i]!);
  }
  out.push(pts[pts.length - 1]!);
  return out;
}

export function polylineLength(points: Vec3[], closed: boolean): number {
  let s = 0;
  for (let i = 1; i < points.length; i++) s += dist(points[i - 1]!, points[i]!);
  if (closed && points.length > 2) s += dist(points[points.length - 1]!, points[0]!);
  return s;
}

export function dist(a: Vec3, b: Vec3): number {
  return Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
}

/** Achsparalleles Rechteck? Dann Breite/Tiefe in der Ebene und Ecke min. */
export function rectInfo(s: Sketch): { min: UV; w: number; h: number } | null {
  if (!s.closed || s.points.length !== 4) return null;
  const uv = s.points.map((p) => toUV(s.plane, p));
  const us = uv.map((q) => q.u);
  const vs = uv.map((q) => q.v);
  const minU = Math.min(...us);
  const minV = Math.min(...vs);
  const w = Math.max(...us) - minU;
  const h = Math.max(...vs) - minV;
  const axisAligned = uv.every((q) => (Math.abs(q.u - minU) < 1e-6 || Math.abs(q.u - minU - w) < 1e-6) && (Math.abs(q.v - minV) < 1e-6 || Math.abs(q.v - minV - h) < 1e-6));
  return axisAligned && w > 0 && h > 0 ? { min: { u: minU, v: minV }, w, h } : null;
}
